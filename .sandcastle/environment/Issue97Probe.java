import com.codeying.App;
import com.codeying.dto.common.ai_assistant.AiAssistantMessageSendDTO;
import com.codeying.entity.Dish;
import com.codeying.exception.BusinessException;
import com.codeying.service.*;
import com.codeying.vo.common.ai_assistant.AiAssistantSendReplyVO;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.plugin.*;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;
import org.springframework.boot.SpringApplication;
import org.springframework.context.annotation.*;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.lang.reflect.Proxy;
import java.nio.file.Path;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.*;

/**
 * #97 JDK 21，使用 Issue85Probe 的后端编译结果和本机隔离配置。预留空 ID 970001，退出时清理本轮夹具。
 * <pre>
 * $out = New-Item -ItemType Directory -Force .scratch/p1/issue97
 * java "-Djava.io.tmpdir=$($out.FullName)" "-Djdk.net.unixdomain.tmpdir=$($out.FullName)" "-Duser.timezone=Asia/Shanghai" "-Dfile.encoding=UTF-8" "@.scratch/p1/tmp/cp.txt" .sandcastle/environment/Issue97Probe.java .scratch/p1/tmp/application-cal.yml
 * </pre>
 */
public class Issue97Probe {
    static final long ID = 970001;
    static final String TAG = "probe97-" + UUID.randomUUID().toString().substring(0, 8);
    static final ThreadLocal<Round> current = new ThreadLocal<>();
    static JdbcTemplate sql;
    static AiAssistantApplicationService assistant;
    static long session;

    @Configuration(proxyBeanMethods = false)
    public static class Fixtures {
        @Bean Gate gate() { return new Gate(); }
        @Bean @Primary AiModelService localModel() { return (prompt, text) -> current.get().chat(prompt); }
        @Bean @Primary AnalysisApplicationService selection() { return local(AnalysisApplicationService.class); }
        @Bean @Primary AnalysisObservationService exposure() { return local(AnalysisObservationService.class); }

        // 固定唯一候选，跳过推荐曝光写入。菜品、会话和消息仍全部通过实际 Mapper。
        static <T> T local(Class<T> type) {
            return type.cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type},
                    (proxy, method, args) -> switch (method.getName()) {
                        case "listRecommendedDishIdsForUser" -> List.of(ID);
                        case "listHeatPredictions" -> List.of();
                        case "recordRecommendationExposure" -> null;
                        case "equals" -> proxy == args[0];
                        case "hashCode" -> System.identityHashCode(proxy);
                        case "toString" -> type.getSimpleName();
                        default -> throw new AssertionError(method.getName());
                    }));
        }
    }

    enum Change { PRICE, ROLLBACK, STOP, CLOSE, DELETE }

    static class Round implements TransactionSynchronization {
        final Change change;
        final long initial = messages();
        final CountDownLatch model = new CountDownLatch(1), reply = new CountDownLatch(1);
        final CountDownLatch staged = new CountDownLatch(1), commit = new CountDownLatch(1);
        long txStart, txMs, modelMs, reader;
        int completion = -1, lockedPrice = -1, inserts;
        boolean modelTx, modelConnection, injected;

        Round(Change change) { this.change = change; }

        String chat(String prompt) {
            check(prompt.contains(TAG) && prompt.contains("\"price\":18") && model.getCount() == 1, "wrong candidates");
            modelTx = TransactionSynchronizationManager.isActualTransactionActive();
            modelConnection = TransactionSynchronizationManager.hasResource(sql.getDataSource());
            long start = System.nanoTime();
            model.countDown();
            await(reply);
            modelMs = elapsed(start);
            return "{\"reply\":\"fixture\",\"dishes\":[{\"dishId\":" + ID + "}],\"action\":\"suggest_dish\",\"payload\":null}";
        }

        AiAssistantSendReplyVO send() {
            var body = new AiAssistantMessageSendDTO();
            body.setSessionId(session);
            body.setContent("推荐一道菜");
            current.set(this);
            try { return assistant.sendMessage(ID, body); }
            finally { current.remove(); }
        }

        public void beforeCommit(boolean readOnly) {
            if (change == Change.PRICE) {
                staged.countDown();
                await(commit);
            }
        }

        public void afterCompletion(int status) {
            completion = status;
            txMs = elapsed(txStart);
        }
    }

    @Intercepts({
        @Signature(type=Executor.class, method="query", args={MappedStatement.class,Object.class,RowBounds.class,ResultHandler.class}),
        @Signature(type=Executor.class, method="update", args={MappedStatement.class,Object.class})
    })
    public static class Gate implements Interceptor {
        public Object intercept(Invocation call) throws Throwable {
            Round r = current.get();
            if (r == null) return call.proceed();
            var statement = (MappedStatement) call.getArgs()[0];
            String id = statement.getId();
            if (r.txStart == 0 && TransactionSynchronizationManager.isActualTransactionActive()) {
                r.txStart = System.nanoTime();
                TransactionSynchronizationManager.registerSynchronization(r);
            }
            boolean shared = id.contains(".DishMapper.") && statement.getBoundSql(call.getArgs()[1])
                    .getSql().toLowerCase(java.util.Locale.ROOT).contains("for share");
            Object result = call.proceed();
            if (shared || id.endsWith(".AiAssistantMessageMapper.insert") || id.endsWith(".AiAssistantSessionMapper.update")) {
                check(TransactionSynchronizationManager.isActualTransactionActive() && number("SELECT @@autocommit") == 0,
                        "write or lock outside transaction");
                if (r.reader == 0) r.reader = number("SELECT CONNECTION_ID()");
                check(r.reader == number("SELECT CONNECTION_ID()"), "different write connection");
                if (shared) {
                    var rows = (List<?>) result;
                    r.lockedPrice = rows.isEmpty() ? 0 : ((Dish) rows.getFirst()).getPrice().intValueExact();
                } else if (id.endsWith(".insert")) {
                    r.inserts++;
                } else if (r.change == Change.ROLLBACK) {
                    check((int) result == 1 && messages() == r.initial + 2 && state().equals("suggest_dish"), "missing staged writes");
                    r.injected = true;
                    throw new IllegalStateException("probe97 after both inserts and session update");
                }
            }
            return result;
        }
    }

    static boolean race(Change change) throws Exception {
        sql.update("UPDATE dish SET price=18,status=1 WHERE id=? AND name=?", ID, TAG);
        sql.update("UPDATE ai_assistant_session SET status=1,pending_action='before' WHERE id=? AND user_id=?", session, ID);
        var r = new Round(change);
        // 连接 B 在 A 完成前一直保留。模型返回后，A 即便重新取连接，也不能复用 B。
        try (var connection = sql.getDataSource().getConnection(); var pool = Executors.newSingleThreadExecutor()) {
            connection.setAutoCommit(false);
            var other = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            long writer = other.queryForObject("SELECT CONNECTION_ID()", Long.class);
            long start = System.nanoTime();
            var work = pool.submit(r::send);
            AiAssistantSendReplyVO result = null;
            try {
                await(r.model);
                int changed = switch (change) {
                    case PRICE, ROLLBACK -> other.update("UPDATE dish SET price=23 WHERE id=? AND name=?", ID, TAG);
                    case STOP -> other.update("UPDATE dish SET status=0 WHERE id=? AND name=?", ID, TAG);
                    case CLOSE -> other.update("UPDATE ai_assistant_session SET status=2 WHERE id=? AND user_id=?", session, ID);
                    case DELETE -> other.update("DELETE FROM dish WHERE id=? AND name=?", ID, TAG);
                };
                check(changed == 1, "fixture update failed");
                connection.commit();
                // 仅模拟模型耗时。顺序由两个闩锁和实际提交保证。
                CompletableFuture.delayedExecutor(300, TimeUnit.MILLISECONDS).execute(r.reply::countDown);
                if (change == Change.PRICE) {
                    await(r.staged);
                    try {
                        lock(other);
                        throw new AssertionError("dish not locked before commit");
                    } catch (DataAccessException blocked) {
                        check(blocked.getMostSpecificCause() instanceof SQLException e && e.getErrorCode() == 3572, "expected NOWAIT 3572");
                    } finally { connection.rollback(); }
                    r.commit.countDown();
                }
                try { result = work.get(15, TimeUnit.SECONDS); }
                catch (ExecutionException e) {
                    if (!r.injected && !(change == Change.CLOSE && e.getCause() instanceof BusinessException)) throw e;
                }
            } finally {
                r.reply.countDown();
                r.commit.countDown();
                connection.rollback();
            }
            long totalMs = elapsed(start);
            check(r.reader != 0 && r.reader != writer && r.inserts == 2, "missing independent write transaction");
            long delta = messages() - r.initial;
            int price = 0;
            boolean rollback = change == Change.ROLLBACK || change == Change.CLOSE;
            if (rollback) {
                check(r.injected == (change == Change.ROLLBACK) && r.completion == TransactionSynchronization.STATUS_ROLLED_BACK && result == null
                        && delta == 0 && state().equals("before"), "partial rollback");
                if (change == Change.CLOSE)
                    check(number("SELECT status FROM ai_assistant_session WHERE id=? AND user_id=?", session, ID) == 2, "closed session restored");
            } else {
                check(r.completion == TransactionSynchronization.STATUS_COMMITTED && delta == 2, "missing commit");
                check(number("SELECT COUNT(*) FROM ai_assistant_message WHERE session_id=? AND "
                        + "((id=? AND sender_type=1) OR (id=? AND sender_type=2))", session,
                        result.getUserMessageId(), result.getAssistantMessageId()) == 2, "wrong message pair");
                if (change == Change.PRICE) {
                    lock(other);
                    connection.rollback();
                    check(result.getDishes().size() == 1 && result.getDishes().getFirst().getDishId() == ID
                            && "suggest_dish".equals(result.getAction()) && result.getAction().equals(state()), "missing card");
                    price = result.getDishes().getFirst().getPrice().intValueExact();
                    System.out.println("FOR UPDATE NOWAIT beforeCommit=3572 afterCommit=acquired");
                } else {
                    check(result.getDishes().isEmpty() && result.getAction() == null && result.getReply().contains("重试"), "unsafe card");
                }
            }
            int expected = switch (change) { case PRICE, ROLLBACK -> 23; case CLOSE -> 18; default -> 0; };
            check(r.lockedPrice == expected, "wrong FOR SHARE read");
            System.out.printf("%s writer=%d writeTx=%d prompt=18 sharedPrice=%s cardPrice=%s inserts=%d delta=%d rollback=%s "
                            + "modelTx=%s modelBound=%s modelMs=%d firstTxSqlToCompletionMs=%d totalMs=%d%n",
                    change, writer, r.reader, r.lockedPrice == 0 ? "none" : r.lockedPrice, price == 0 ? "none" : price, r.inserts, delta, rollback,
                    r.modelTx, r.modelConnection, r.modelMs, r.txMs, totalMs);
            return !r.modelTx && !r.modelConnection && (change != Change.PRICE || price == 23);
        }
    }

    static void lock(JdbcTemplate other) {
        check(other.queryForObject("SELECT id FROM dish WHERE id=? AND name=? FOR UPDATE NOWAIT", Long.class, ID, TAG) == ID, "dish missing");
    }

    static void exercise() throws Exception {
        check(number("SELECT COUNT(*) FROM user WHERE id=?", ID) == 0 && number("SELECT COUNT(*) FROM dish WHERE id=?", ID) == 0
                && number("SELECT COUNT(*) FROM category WHERE id=?", ID) == 0 && number("SELECT COUNT(*) FROM dish_flavor WHERE dish_id=?", ID) == 0
                && number("SELECT COUNT(*) FROM address_book WHERE user_id=?", ID) == 0
                && number("SELECT COUNT(*) FROM ai_assistant_session WHERE user_id=?", ID) == 0, "reserved fixture in use");
        sql.update("INSERT INTO user(id,openid,name) VALUES(?,?,?)", ID, TAG, TAG);
        try {
            sql.update("INSERT INTO category(id,type,name) VALUES(?,1,?)", ID, TAG);
            sql.update("INSERT INTO dish(id,name,category_id,price,status) VALUES(?,?,?,18,1)", ID, TAG, ID);
            session = assistant.openSession(ID).getId();
            boolean ok = true;
            for (var change : Change.values()) ok &= race(change);
            check(ok, "stale card or transaction held across model call");
        } finally {
            sql.update("DELETE m FROM ai_assistant_message m JOIN ai_assistant_session s ON m.session_id=s.id "
                    + "JOIN user u ON s.user_id=u.id WHERE u.id=? AND u.openid=?", ID, TAG);
            sql.update("DELETE s FROM ai_assistant_session s JOIN user u ON s.user_id=u.id WHERE u.id=? AND u.openid=?", ID, TAG);
            sql.update("DELETE FROM dish WHERE id=? AND name=?", ID, TAG);
            sql.update("DELETE FROM category WHERE id=? AND name=?", ID, TAG);
            sql.update("DELETE FROM user WHERE id=? AND openid=?", ID, TAG);
            check((session == 0 || messages() == 0) && number("SELECT COUNT(*) FROM ai_assistant_session WHERE user_id=?", ID) == 0
                    && number("SELECT COUNT(*) FROM user WHERE id=?", ID) == 0 && number("SELECT COUNT(*) FROM dish WHERE id=?", ID) == 0
                    && number("SELECT COUNT(*) FROM category WHERE id=?", ID) == 0, "fixture cleanup");
            System.out.println("CLEAN user/category/dish/session/messages=0");
        }
    }

    public static void main(String[] args) throws Exception {
        var app = new SpringApplication(App.class, Fixtures.class);
        app.addInitializers(context -> {
            var env = context.getEnvironment();
            check(env.getRequiredProperty("spring.datasource.druid.url").split("\\?", 2)[0].equals("jdbc:mysql://127.0.0.1:33491/sandcastle_fixture")
                    && "127.0.0.1".equals(env.getProperty("spring.data.redis.host"))
                    && "16491".equals(env.getProperty("spring.data.redis.port")), "isolated services required");
        });
        try (var context = app.run("--spring.config.location=" + Path.of(args[0]).toAbsolutePath().toUri(),
                "--spring.profiles.active=dev,afk", "--server.address=127.0.0.1", "--server.port=0",
                "--spring.main.banner-mode=off", "--logging.level.root=OFF", "--mybatis-plus.global-config.banner=false",
                "--analysis.task.enabled=false", "--order-risk.task.scoring-enabled=false",
                "--order.payment-expiry.after-id=-1", "--order.payment-expiry.initial-delay-ms=600000",
                "--analysis.xgboost.enabled=false", "--sky.wechat.mock-login=true")) {
            assistant = context.getBean(AiAssistantApplicationService.class);
            sql = context.getBean(JdbcTemplate.class);
            check("sandcastle_fixture".equals(sql.queryForObject("SELECT DATABASE()", String.class))
                    && number("SELECT @@port") == 33491, "wrong MySQL instance");
            System.out.println("MySQL=" + sql.queryForObject("SELECT VERSION()", String.class)
                    + " isolation=" + sql.queryForObject("SELECT @@transaction_isolation", String.class));
            exercise();
        }
    }

    static long number(String query, Object... args) { return sql.queryForObject(query, Long.class, args); }
    static long messages() { return number("SELECT COUNT(*) FROM ai_assistant_message WHERE session_id=?", session); }
    static String state() { return sql.queryForObject("SELECT pending_action FROM ai_assistant_session WHERE id=? AND user_id=?", String.class, session, ID); }
    static long elapsed(long start) { return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start); }
    static void await(CountDownLatch latch) {
        try { check(latch.await(15, TimeUnit.SECONDS), "synchronization timeout"); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new AssertionError(e); }
    }
    static void check(boolean ok, String message) { if (!ok) throw new AssertionError(message); }
}
