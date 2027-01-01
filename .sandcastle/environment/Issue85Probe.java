import com.codeying.App;
import com.codeying.dto.user.order.OrdersPaymentDTO;
import com.codeying.exception.OrderBusinessException;
import com.codeying.service.OrdersApplicationService;
import org.springframework.aop.support.AopUtils;
import org.springframework.boot.SpringApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.*;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.locks.LockSupport;

/**
 * 项目根目录用 JDK 21 和 PowerShell 运行。cp.txt 是 JDK 参数文件，
 * 用 -cp 指向已编译的后端 target/classes 及依赖，长路径整体加双引号。
 * <pre>
 * $out = New-Item -ItemType Directory -Force .scratch/p1/issue85
 * java "-Djava.io.tmpdir=$($out.FullName)" "-Duser.timezone=Asia/Shanghai" "-Dfile.encoding=UTF-8" "@.scratch/p1/tmp/cp.txt" .sandcastle/environment/Issue85Probe.java .scratch/p1/tmp/application-cal.yml
 * </pre>
 * 隔离配置连接本机 127.0.0.1 的 MySQL 33491/sandcastle_fixture 和 Redis 16491。
 * MySQL 需两条同账号连接且能在 PROCESSLIST 中看见自己的 SQL。运行时停用同库其他写入及到期任务。
 * 预留用户 8585001 及从 8585001 起的空订单区间。退出时按本次标记清理，自增值会向前推进。
 */
public class Issue85Probe {
    private static final long AFTER = 8585001, USER = 8585001;
    private static final Instant START = Instant.parse("2026-01-01T04:00:00Z");
    private static volatile Instant now = START;
    private static final String TAG = "issue85-" + UUID.randomUUID().toString().substring(0, 8) + "-";
    private static JdbcTemplate sql;
    private static TransactionTemplate transaction;
    private static OrdersApplicationService orders;
    private static long nextId = AFTER;

    @Configuration(proxyBeanMethods = false)
    public static class Fixtures {
        @Bean @Primary
        Clock probeClock() { return new ProbeClock(ZoneOffset.UTC); }
    }

    private static class ProbeClock extends Clock {
        private final ZoneId zone;
        ProbeClock(ZoneId zone) { this.zone = zone; }
        public ZoneId getZone() { return zone; }
        public Clock withZone(ZoneId zone) { return new ProbeClock(zone); }
        public Instant instant() { return now; }
    }

    public static void main(String[] args) throws Exception {
        var app = new SpringApplication(App.class, Fixtures.class);
        app.addInitializers(context -> {
            var env = context.getEnvironment();
            check(env.getRequiredProperty("spring.datasource.druid.url").split("\\?", 2)[0]
                    .equals("jdbc:mysql://127.0.0.1:33491/sandcastle_fixture"), "isolated MySQL required");
            check("127.0.0.1".equals(env.getProperty("spring.data.redis.host"))
                    && "16491".equals(env.getProperty("spring.data.redis.port")), "isolated Redis required");
        });
        try (var context = app.run("--spring.config.location=" + Path.of(args[0]).toAbsolutePath().toUri(),
                "--spring.profiles.active=dev,afk", "--server.address=127.0.0.1", "--server.port=0",
                "--logging.level.root=OFF", "--spring.main.banner-mode=off", "--mybatis-plus.global-config.banner=false",
                "--analysis.task.enabled=false", "--order-risk.task.scoring-enabled=false",
                "--order.payment-expiry.after-id=" + AFTER, "--order.payment-expiry.interval-ms=600000",
                "--order.payment-expiry.initial-delay-ms=600000")) {
            orders = context.getBean(OrdersApplicationService.class);
            sql = context.getBean(JdbcTemplate.class);
            transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            check(AopUtils.isAopProxy(orders), "Spring service proxy");
            check("sandcastle_fixture".equals(sql.queryForObject("SELECT DATABASE()", String.class)), "fixture DB");
            check(sql.queryForObject("SELECT COUNT(*) FROM orders WHERE id>=?", Long.class, AFTER) == 0,
                    "order range must be empty");
            sql.update("INSERT INTO user(id,openid) VALUES(?,?)", USER, TAG);
            try {
                long legacy = insert();
                var original = state(legacy);
                boundaries();
                exclusions();
                race(First.PAYMENT);
                race(First.EXPIRY);
                race(First.LOCK_ONLY);
                check(state(legacy).equals(original), "boundary order preserved");
                pay(legacy);
                paid(legacy, 900);
                System.out.println("PASS legacy order excluded and payable");
            } finally {
                sql.update("DELETE FROM orders WHERE user_id=? AND id>=? AND id<? AND number=CONCAT(?,id)",
                        USER, AFTER, nextId, TAG);
                sql.update("DELETE FROM user WHERE id=? AND openid=?", USER, TAG);
            }
            check(sql.queryForObject("SELECT COUNT(*) FROM orders WHERE user_id=?", Long.class, USER) == 0
                    && sql.queryForObject("SELECT COUNT(*) FROM user WHERE id=?", Long.class, USER) == 0, "fixture cleanup");
            System.out.println("PASS fixture cleanup");
        }
    }

    private static void boundaries() {
        long before = insert();
        now = START.plusSeconds(899);
        expire(0);
        pay(before);
        paid(before, 899);

        now = START.plusSeconds(900);
        pay(before);
        orders.markPaid(before);
        paid(before, 899);
        long exact = insert();
        rejected(() -> pay(exact));
        rejected(() -> orders.markPaid(exact));
        expire(1);
        expired(exact, 900);

        now = START.plusSeconds(901);
        long after = insert();
        rejected(() -> pay(after));
        expire(1);
        expire(0);
        expired(exact, 900);
        expired(after, 901);
        paid(before, 899);
        System.out.println("PASS 14:59 paid, 15:00 and 15:01 expired, retries preserve timestamps");
    }

    private static void exclusions() {
        long unpaid = insert(), paid = insert(), inconsistent = insert();
        now = START.plusSeconds(899);
        pay(paid);
        orders.cancelByUser(USER, unpaid);
        orders.cancelByUser(USER, paid);
        sql.update("UPDATE orders SET pay_status=1 WHERE id=?", inconsistent);
        now = START.plusSeconds(900);
        expire(0);
        check(state(unpaid).status == 6 && state(paid).status == 6, "manual cancellation");
        check(state(inconsistent).equals(new State(1, 1, null, null, null)), "paid flag preserved");
        System.out.println("PASS manual cancellation from 1 and 2, status 1 with paid flag excluded");
    }

    private enum First { PAYMENT, EXPIRY, LOCK_ONLY }

    // 第一笔事务持锁，等 MySQL 确认第二条连接已经发来冲突语句后才提交。
    private static void race(First first) throws Exception {
        long id = insert();
        now = START.plusSeconds(first == First.EXPIRY ? 900 : 899);
        var connection = new CompletableFuture<Long>();
        try (var worker = Executors.newSingleThreadExecutor()) {
            Future<?> result = transaction.execute(tx -> {
                long holder = connectionId();
                switch (first) {
                    case PAYMENT -> { pay(id); now = START.plusSeconds(900); }
                    case EXPIRY -> expire(1);
                    case LOCK_ONLY -> sql.queryForObject("SELECT id FROM orders WHERE id=? FOR UPDATE", Long.class, id);
                }
                var attempt = worker.submit(() -> {
                    Runnable compete = () -> transaction.executeWithoutResult(other -> {
                        connection.complete(connectionId());
                        if (first == First.PAYMENT) expire(0);
                        else pay(id);
                    });
                    if (first == First.PAYMENT) compete.run();
                    else rejected(compete);
                });
                long waiter = connection.orTimeout(10, TimeUnit.SECONDS).join();
                check(holder != waiter, "independent MySQL connections");
                String command = first == First.PAYMENT ? "UPDATE%" : "%FOR UPDATE%";
                long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
                while (sql.queryForObject("SELECT COUNT(*) FROM information_schema.PROCESSLIST "
                        + "WHERE ID=? AND UPPER(TRIM(INFO)) LIKE ?", Integer.class, waiter, command) == 0) {
                    check(System.nanoTime() < end, "missing competing SQL " + first);
                    LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(5));
                }
                System.out.printf("LOCK %s holder=%d waiter=%d%n", first, holder, waiter);
                // 等锁期间从 14:59 到 15:00，支付必须在拿锁后重新读时钟。
                now = START.plusSeconds(900);
                return attempt;
            });
            result.get(10, TimeUnit.SECONDS);
        }
        if (first == First.PAYMENT) paid(id, 899);
        else {
            if (first == First.LOCK_ONLY) expire(1);
            expired(id, 900);
        }
        expire(0);
        System.out.println("PASS " + first);
    }

    private static long connectionId() {
        return sql.queryForObject("SELECT CONNECTION_ID()", Long.class);
    }

    private static long insert() {
        long id = nextId++;
        sql.update("INSERT INTO orders(id,number,user_id,address_book_id,order_time,status,pay_status,amount) "
                + "VALUES(?,?,?,?,?,1,0,19)", id, TAG + id, USER, USER, Timestamp.from(START));
        return id;
    }

    private static void pay(long id) {
        var body = new OrdersPaymentDTO();
        body.setOrderNumber(TAG + id);
        orders.paymentMock(USER, body);
    }

    private static void rejected(Runnable payment) {
        try { payment.run(); }
        catch (OrderBusinessException expected) { return; }
        throw new AssertionError("late payment succeeded");
    }

    private static void expire(int expected) {
        int affected = orders.expireUnpaidOrders();
        check(affected == expected, "expired " + affected + ", expected " + expected);
    }

    private record State(int status, int paid, Timestamp checkout, Timestamp cancel, String reason) {}

    private static State state(long id) {
        return sql.queryForObject("SELECT status,pay_status,checkout_time,cancel_time,cancel_reason FROM orders WHERE id=?",
                (rs, n) -> new State(rs.getInt(1), rs.getInt(2), rs.getTimestamp(3), rs.getTimestamp(4), rs.getString(5)), id);
    }

    private static void paid(long id, int seconds) {
        check(state(id).equals(new State(2, 1, Timestamp.from(START.plusSeconds(seconds)), null, null)), "paid " + id);
    }

    private static void expired(long id, int seconds) {
        check(state(id).equals(new State(6, 0, null, Timestamp.from(START.plusSeconds(seconds)), "超时未支付")), "expired " + id);
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
