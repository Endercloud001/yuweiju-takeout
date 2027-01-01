import com.codeying.App;
import com.codeying.constant.RedisKeys;
import com.codeying.dto.user.order.OrdersSubmitDTO;
import com.codeying.dto.user.shoppingcart.ShoppingCartChangeDTO;
import com.codeying.entity.ShoppingCart;
import com.codeying.exception.OrderBusinessException;
import com.codeying.service.OrdersApplicationService;
import com.codeying.service.ShoppingCartService;
import com.codeying.utils.BaiduMapUtil;
import org.apache.ibatis.cache.CacheKey;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.plugin.*;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;
import org.springframework.aop.support.AopUtils;
import org.springframework.boot.SpringApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.locks.LockSupport;

/**
 * #67 仅调查。JDK 21，仓库根目录，cp.txt 按 Issue85Probe 的方式指向已编译后端和依赖。
 * <pre>
 * $out = New-Item -ItemType Directory -Force .scratch/p1/issue67
 * java "-Djava.io.tmpdir=$($out.FullName)" "-Djdk.net.unixdomain.tmpdir=$($out.FullName)" "-Duser.timezone=Asia/Shanghai" "-Dfile.encoding=UTF-8" "@.scratch/p1/tmp/cp.txt" .sandcastle/environment/Issue67Probe.java .scratch/p1/tmp/application-cal.yml
 * </pre>
 * 仅用本机专属测试库，预留空用户和地址 670001、在售菜品 900001。需三条连接，可查看本账号 PROCESSLIST。
 * 两个线程通过业务代理操作，第三条连接观察锁。退出时只清理本次夹具，不回拨自增计数。
 */
public class Issue67Probe {
    static final long USER = 670001, DISH = 900001;
    static final String TAG = "probe67-" + UUID.randomUUID().toString().substring(0, 8);
    static final String URL = "jdbc:mysql://127.0.0.1:33491/sandcastle_fixture";
    static final ThreadLocal<Attempt> current = new ThreadLocal<>();
    static JdbcTemplate sql;
    static ShoppingCartService cart;
    static OrdersApplicationService orders;

    @Configuration(proxyBeanMethods = false)
    public static class Fixtures {
        @Bean Gate gate() { return new Gate(); }
        @Bean @Primary BaiduMapUtil localMap() {
            return new BaiduMapUtil() {
                @Override public int checkAndGetDrivingMinutes(String shop, String address, String unused) {
                    check(TAG.equals(address), "unexpected delivery address");
                    return 7;
                }
            };
        }
    }

    // findItem 和 findByUser 都委托 selectList。先执行真实查询，再暂停调用者，不替换任何返回值。
    @Intercepts({
        @Signature(type=Executor.class, method="query", args={MappedStatement.class,Object.class,RowBounds.class,ResultHandler.class}),
        @Signature(type=Executor.class, method="query", args={MappedStatement.class,Object.class,RowBounds.class,ResultHandler.class,CacheKey.class,BoundSql.class}),
        @Signature(type=Executor.class, method="update", args={MappedStatement.class,Object.class})
    })
    public static class Gate implements Interceptor {
        public Object intercept(Invocation call) throws Throwable {
            Attempt step = current.get();
            String id = ((MappedStatement) call.getArgs()[0]).getId();
            boolean timeout = step != null && step.timeout && id.endsWith(".ShoppingCartMapper.update");
            // 仅在超时对照组，临时缩短第二条连接的一次行锁等待，原连接归还池前恢复。
            long previous = timeout ? number("SELECT @@session.innodb_lock_wait_timeout") : 0;
            if (timeout) sql.execute("SET SESSION innodb_lock_wait_timeout=2");
            Object result;
            try { result = call.proceed(); }
            finally {
                if (timeout) sql.execute("SET SESSION innodb_lock_wait_timeout=" + previous);
            }
            if (step == null || !id.startsWith("com.codeying.mapper.ShoppingCartMapper.")) return result;
            if (id.endsWith(".selectList") && step.read.getCount() > 0) {
                check(TransactionSynchronizationManager.isActualTransactionActive(), "read outside transaction");
                step.connection = number("SELECT CONNECTION_ID()");
                step.isolation = sql.queryForObject("SELECT @@transaction_isolation", String.class);
                check(number("SELECT @@autocommit") == 0, "auto-commit enabled");
                step.seen = ((List<?>) result).stream().map(ShoppingCart.class::cast)
                        .map(row -> row.getDishFlavor() + ":" + row.getNumber()).toList();
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCompletion(int status) { step.completion = status; }
                });
                step.read.countDown();
                await(step.write);
            } else if (call.getMethod().getName().equals("update")) {
                check(step.connection == number("SELECT CONNECTION_ID()"), "write outside reader connection");
                step.affected = (int) result;
                if (step.action == Action.SUBMIT) {
                    step.order = number("SELECT id FROM orders WHERE user_id=? AND remark=?", USER, TAG);
                    check(number("SELECT COUNT(*) FROM order_detail WHERE order_id=?", step.order) > 0,
                            "missing detail before cart clear");
                }
                step.written.countDown();
                await(step.commit);
            }
            return result;
        }
    }

    // ADD/SUB 操作口味 A，OTHER 加入口味 B。所有用例在两条连接都读取完成后才放行第一条。
    enum Action { ADD, OTHER, SUB, SUBMIT }
    enum Timing { FIRST_COMMITS, WAIT_FOR_LOCK, LOCK_TIMEOUT }

    static class Attempt implements Runnable {
        final Action action;
        final CountDownLatch read = new CountDownLatch(1), write = new CountDownLatch(1);
        final CountDownLatch written = new CountDownLatch(1), commit;
        long connection, order;
        boolean timeout;
        int affected = -1, completion = -1;
        String isolation, rejection;
        List<String> seen;

        Attempt(Action action, boolean hold) {
            this.action = action;
            commit = new CountDownLatch(hold ? 1 : 0);
        }

        public void run() {
            current.set(this);
            var item = new ShoppingCartChangeDTO();
            item.setDishId(DISH);
            item.setDishFlavor(action == Action.OTHER ? "B" : "A");
            try {
                switch (action) {
                    case ADD, OTHER -> cart.addItem(USER, item);
                    case SUB -> cart.subtractItem(USER, item);
                    case SUBMIT -> {
                        var body = new OrdersSubmitDTO();
                        body.setAddressBookId(USER);
                        body.setRemark(TAG);
                        orders.submit(USER, body);
                    }
                }
            } catch (OrderBusinessException rejected) {
                rejection = switch (rejected.getMessage()) {
                    case "购物车清理失败" -> "CLEAR_COUNT";
                    case "购物车写入失败" -> "WRITE_COUNT";
                    default -> throw rejected;
                };
            } catch (RuntimeException failed) {
                Throwable root = failed;
                while (root.getCause() != null) root = root.getCause();
                if (!timeout || !(root instanceof java.sql.SQLException error) || error.getErrorCode() != 1205) throw failed;
                rejection = "LOCK_TIMEOUT_1205";
            } finally {
                current.remove();
            }
            check(completion == (rejection == null ? TransactionSynchronization.STATUS_COMMITTED
                    : TransactionSynchronization.STATUS_ROLLED_BACK), "unexpected transaction outcome");
            if (order > 0 && rejection != null) {
                check(number("SELECT COUNT(*) FROM orders WHERE id=?", order) == 0
                        && number("SELECT COUNT(*) FROM order_detail WHERE order_id=?", order) == 0, "partial rollback");
            }
        }

        int delta() { return rejection != null || action == Action.SUBMIT ? 0 : action == Action.SUB ? -1 : 1; }
        public String toString() {
            return action + "@" + connection + seen + " cartWrite=" + (affected < 0 ? "none" : affected) + " "
                    + (rejection == null ? "COMMIT" : "ROLLBACK(" + rejection + ")");
        }
    }

    static void race(int initial, Action first, Action second) throws Exception {
        race(initial, first, second, Timing.FIRST_COMMITS);
    }

    static void race(int initial, Action first, Action second, Timing timing) throws Exception {
        reset();
        if (initial > 0) sql.update("INSERT INTO shopping_cart(user_id,dish_id,name,dish_flavor,number,amount,create_time)"
                + " SELECT ?,id,name,'A',?,price,NOW() FROM dish WHERE id=?", USER, initial, DISH);
        var a = new Attempt(first, timing != Timing.FIRST_COMMITS);
        var b = new Attempt(second, false);
        b.timeout = timing == Timing.LOCK_TIMEOUT;
        try (var workers = Executors.newFixedThreadPool(2)) {
            var left = workers.submit(a);
            var right = workers.submit(b);
            try {
                await(a.read);
                await(b.read);
                check(a.connection != b.connection && a.isolation.equals(b.isolation), "need two independent transactions");
                a.write.countDown();
                if (timing != Timing.FIRST_COMMITS) {
                    await(a.written);
                    b.write.countDown();
                    observeWait(a.connection, b.connection);
                    if (b.timeout) {
                        right.get(10, TimeUnit.SECONDS);
                        check("LOCK_TIMEOUT_1205".equals(b.rejection), "missing row lock timeout");
                    }
                    a.commit.countDown();
                }
                left.get(15, TimeUnit.SECONDS);
                b.write.countDown();
                right.get(15, TimeUnit.SECONDS);
            } finally {
                a.write.countDown();
                b.write.countDown();
                a.commit.countDown();
            }
        }
        var lines = sql.queryForList("SELECT d.dish_flavor,d.number FROM order_detail d JOIN orders o ON o.id=d.order_id"
                + " WHERE o.user_id=? AND o.remark=? ORDER BY d.id", USER, TAG);
        var rest = sql.queryForList("SELECT dish_flavor,number FROM shopping_cart WHERE user_id=? ORDER BY id", USER);
        int expected = initial + a.delta() + b.delta();
        int actual = java.util.stream.Stream.concat(lines.stream(), rest.stream())
                .mapToInt(row -> ((Number) row.get("number")).intValue()).sum();
        System.out.printf("initial=%d timing=%s isolation=%s %s | %s orders=%d detail[%d]=%s cart[%d]=%s expected=%d actual=%d%n",
                initial, timing, a.isolation, a, b, number("SELECT COUNT(*) FROM orders WHERE user_id=?", USER),
                lines.size(), lines, rest.size(), rest, expected, actual);
    }

    static void observeWait(long holder, long waiter) {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (number("SELECT COUNT(*) FROM information_schema.PROCESSLIST"
                + " WHERE ID=? AND UPPER(TRIM(INFO)) LIKE 'UPDATE%SHOPPING_CART%'", waiter) == 0) {
            check(System.nanoTime() < end, "waiting update not observed");
            LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(10));
        }
        System.out.printf("LOCK WAIT holder=%d waiter=%d before first commit%n", holder, waiter);
    }

    static void reset() {
        for (long id : sql.queryForList("SELECT id FROM orders WHERE user_id=? AND remark=?", Long.class, USER, TAG)) {
            sql.update("DELETE FROM order_detail WHERE order_id=?", id);
            check(number("SELECT COUNT(*) FROM order_detail WHERE order_id=?", id) == 0, "orphan details");
        }
        sql.update("DELETE FROM orders WHERE user_id=? AND remark=?", USER, TAG);
        sql.update("DELETE FROM shopping_cart WHERE user_id=? AND dish_id=? AND dish_flavor IN ('A','B')", USER, DISH);
    }

    static void exercise() throws Exception {
        check(number("SELECT COUNT(*) FROM user WHERE id=?", USER) == 0
                && number("SELECT COUNT(*) FROM address_book WHERE id=? OR user_id=?", USER, USER) == 0
                && number("SELECT COUNT(*) FROM orders WHERE user_id=?", USER) == 0
                && number("SELECT COUNT(*) FROM shopping_cart WHERE user_id=?", USER) == 0, "reserved fixture already in use");
        check(number("SELECT COUNT(*) FROM dish WHERE id=? AND status=1", DISH) == 1, "missing saleable fixture dish");
        sql.update("INSERT INTO user(id,openid,name) VALUES(?,?,?)", USER, TAG, TAG);
        try {
            sql.update("INSERT INTO address_book(id,user_id,phone,detail) VALUES(?,?,'0',?)", USER, USER, TAG);
            race(1, Action.ADD, Action.ADD);
            race(1, Action.ADD, Action.ADD, Timing.WAIT_FOR_LOCK);
            race(1, Action.ADD, Action.ADD, Timing.LOCK_TIMEOUT);
            race(0, Action.ADD, Action.ADD);
            race(0, Action.ADD, Action.OTHER);
            for (int n : List.of(1, 2)) {
                race(n, Action.ADD, Action.SUB);
                race(n, Action.SUB, Action.ADD);
                race(n, Action.SUB, Action.SUBMIT);
                race(n, Action.SUBMIT, Action.SUB);
            }
            for (Action add : List.of(Action.ADD, Action.OTHER)) {
                race(1, add, Action.SUBMIT);
                race(1, Action.SUBMIT, add);
            }
        } finally {
            reset();
            sql.update("DELETE FROM address_book WHERE id=? AND user_id=? AND detail=?", USER, USER, TAG);
            sql.update("DELETE FROM user WHERE id=? AND openid=?", USER, TAG);
            check(number("SELECT COUNT(*) FROM user WHERE id=?", USER) == 0
                    && number("SELECT COUNT(*) FROM address_book WHERE user_id=?", USER) == 0
                    && number("SELECT COUNT(*) FROM orders WHERE user_id=?", USER) == 0
                    && number("SELECT COUNT(*) FROM shopping_cart WHERE user_id=?", USER) == 0, "fixture cleanup");
            System.out.println("CLEAN user/address/orders/details/cart=0");
        }
    }

    public static void main(String[] args) throws Exception {
        var app = new SpringApplication(App.class, Fixtures.class);
        app.addInitializers(context -> {
            var env = context.getEnvironment();
            check(env.getRequiredProperty("spring.datasource.druid.url").split("\\?", 2)[0].equals(URL)
                    && "127.0.0.1".equals(env.getProperty("spring.data.redis.host"))
                    && "16491".equals(env.getProperty("spring.data.redis.port")), "isolated services required");
        });
        try (var context = app.run("--spring.config.location=" + Path.of(args[0]).toAbsolutePath().toUri(),
                "--spring.profiles.active=dev,afk", "--server.address=127.0.0.1", "--server.port=0",
                "--spring.main.banner-mode=off", "--logging.level.root=OFF", "--mybatis-plus.global-config.banner=false",
                "--analysis.task.enabled=false", "--order-risk.task.scoring-enabled=false",
                "--order.payment-expiry.after-id=-1", "--order.payment-expiry.initial-delay-ms=600000",
                "--analysis.xgboost.enabled=false", "--sky.wechat.mock-login=true")) {
            cart = context.getBean(ShoppingCartService.class);
            orders = context.getBean(OrdersApplicationService.class);
            sql = context.getBean(JdbcTemplate.class);
            check(AopUtils.isAopProxy(cart) && AopUtils.isAopProxy(orders), "Spring proxies required");
            check("sandcastle_fixture".equals(sql.queryForObject("SELECT DATABASE()", String.class))
                    && number("SELECT @@port") == 33491, "wrong MySQL instance");
            check(Boolean.FALSE.equals(context.getBean(StringRedisTemplate.class).hasKey(RedisKeys.aiRecommendContextKey(USER))),
                    "existing recommendation context");
            System.out.println("Spring cart+order proxies active. MySQL=" + sql.queryForObject("SELECT VERSION()", String.class)
                    + " engine=" + sql.queryForObject("SELECT engine FROM information_schema.tables"
                    + " WHERE table_schema=DATABASE() AND table_name='shopping_cart'", String.class)
                    + " indexes=" + sql.queryForList("SELECT index_name,column_name,non_unique FROM information_schema.statistics"
                    + " WHERE table_schema=DATABASE() AND table_name='shopping_cart' ORDER BY index_name,seq_in_index"));
            exercise();
        }
    }

    static long number(String query, Object... args) { return sql.queryForObject(query, Long.class, args); }
    static void await(CountDownLatch latch) throws InterruptedException {
        check(latch.await(15, TimeUnit.SECONDS), "synchronization timeout");
    }
    static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }
}
