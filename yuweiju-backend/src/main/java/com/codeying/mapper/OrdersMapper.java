package com.codeying.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.codeying.entity.Orders;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.math.BigDecimal;
import java.util.Date;

/**
 * 订单 Mapper。
 *
 * @author Endercloud
 */
public interface OrdersMapper extends BaseMapper<Orders> {
    /** 在事务内锁定指定订单，顾客支付同时核对归属，查不到返回 null。 */
    default Orders lockForPayment(Long orderId, Long userId) {
        return selectOne(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<Orders>()
                .eq("id", orderId).eq(userId != null, "user_id", userId).last("FOR UPDATE"));
    }

    /** 分界 ID 不包含在本次扫描内。由数据库核对旧状态，返回实际取消数。 */
    default int expireUnpaid(long afterId, Date cutoff, Date now) {
        return update(null, new com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper<Orders>()
                .gt("id", afterId).le("order_time", cutoff)
                .eq("status", Orders.PENDING_PAYMENT).eq("pay_status", Orders.UN_PAID)
                .set("status", Orders.CANCELLED).set("cancel_time", now).set("cancel_reason", "超时未支付"));
    }

    /**
     * Pays a pending order exactly once; optional owner binds a user payment.
     * @param orderId stored order ID
     * @param userId authenticated owner, null only for trusted markPaid callers
     * @param checkoutTime first successful simulated payment time
     * @return affected rows, zero when the expected old state/owner no longer matches
     */
    default int payPending(Long orderId, Long userId, Date checkoutTime) {
        return update(null, new com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper<Orders>()
                .eq("id", orderId).eq(userId != null, "user_id", userId)
                .eq("status", Orders.PENDING_PAYMENT)
                .set("status", Orders.TO_BE_CONFIRMED).set("pay_status", Orders.PAID)
                .set("checkout_time", checkoutTime));
    }

    /**
     * Persists only an expected fulfillment state; user transitions also bind ownership.
     * @param update fields belonging to this transition, including the stored ID
     * @param expectedStatus exact state observed by the use case
     * @param userId authenticated owner, null for administrator transitions
     * @return affected rows; zero is a conflict and must fail the use case
     */
    default int transitionFrom(Orders update, Integer expectedStatus, Long userId) {
        return update(update, new com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper<Orders>()
                .eq("id", update.getId()).eq("status", expectedStatus)
                .eq(userId != null, "user_id", userId));
    }

    /** Finds a stored order under the authenticated owner, without recomputing fees. */
    default Orders findOwned(@Param("userId") Long userId, @Param("orderId") Long orderId) {
        return selectOne(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<Orders>()
                .eq("user_id", userId).eq("id", orderId).last("limit 1"));
    }
    /** Resolves the owned stored order for simulated payment. */
    default Orders findByNumberOwned(@Param("userId") Long userId, @Param("number") String number) {
        return selectOne(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<Orders>()
                .eq("user_id", userId).eq("number", number).last("limit 1"));
    }
    /** User history with original latest-first ordering and optional status. */
    default com.baomidou.mybatisplus.core.metadata.IPage<Orders> findHistoryPage(
            com.baomidou.mybatisplus.extension.plugins.pagination.Page<Orders> page, @Param("userId") Long userId, @Param("status") Integer status) {
        return selectPage(page, new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<Orders>()
                .eq("user_id", userId).eq(status != null, "status", status).orderByDesc("order_time").orderByDesc("id"));
    }

    /** Inclusive actual aggregation, SQL failures propagate to the use case. */
    com.codeying.vo.admin.report.OrderBusinessAggregate aggregateBusinessByOrderTimeRange(
            @Param("begin") Date begin, @Param("end") Date end, @Param("completed") int completed);

    /** All-history overview, without a date filter. */
    @Select("select count(*) from orders")
    Long countAllOrders();

    /** All-history count for the requested business status. */
    @Select("select count(*) from orders where status = #{status}")
    Long countByStatus(@Param("status") int status);


    /** Administrator filters with inclusive time bounds and latest-risk predicates.
     * SQL failures, including risk filtering failures, propagate to the caller.
     */
    com.baomidou.mybatisplus.core.metadata.IPage<Orders> selectAdminConditionPage(
            com.baomidou.mybatisplus.extension.plugins.pagination.Page<Orders> page,
            @Param("query") com.codeying.dto.admin.order.OrderConditionQuery query,
            @Param("begin") Date begin, @Param("end") Date end,
            @Param("riskLevel") String riskLevel);


    /**
     * 统计指定时间范围内的订单数量。
     *
     * @param begin 开始时间
     * @param end   结束时间
     * @return 订单数量
     */
    @Select("select count(1) from orders where order_time >= #{begin} and order_time <= #{end}")
    Long countByOrderTimeRange(@Param("begin") Date begin, @Param("end") Date end);

    /**
     * 统计指定状态且在时间范围内的订单数量。
     *
     * @param status 订单状态
     * @param begin  开始时间
     * @param end    结束时间
     * @return 订单数量
     */
    @Select("select count(1) from orders where status = #{status} and order_time >= #{begin} and order_time <= #{end}")
    Long countByStatusAndOrderTimeRange(@Param("status") Integer status, @Param("begin") Date begin, @Param("end") Date end);

    /**
     * 统计指定状态且在时间范围内的营业额。
     *
     * @param status 订单状态
     * @param begin  开始时间
     * @param end    结束时间
     * @return 营业额（单位：元）
     */
    BigDecimal sumAmountByStatusAndOrderTimeRange(@Param("status") Integer status, @Param("begin") Date begin, @Param("end") Date end);

    /** Recent owned orders used by the existing AI history preference rule. */
    default java.util.List<Orders> listRecentForRecommendation(Long userId, int limit) {
        return selectList(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<Orders>()
                .eq("user_id", userId).orderByDesc("order_time").last("limit " + limit));
    }


    /** Completed orders in the existing half-open analysis/history window. */
    default java.util.List<Orders> listCompletedInWindow(Date begin, Date end) {
        return selectList(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<Orders>()
                .eq("status", Orders.COMPLETED).ge("order_time", begin).lt("order_time", end));
    }

    /** Orders in the existing half-open 90-day training + 30-day holdout window. */
    default java.util.List<Orders> findRiskWindow(Date begin, Date end) {
        return selectList(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<Orders>().ge("order_time",begin).lt("order_time",end));
    }
    /** Explicit paid-order backfill candidates; limit is clamped by Service. */
    java.util.List<Orders> findRiskBackfill(@Param("begin") Date begin, @Param("limit") int limit);
    /** Inclusive per-user historical frequency with optional cancellation status. */
    Long countRiskHistory(@Param("userId") Long userId, @Param("begin") Date begin, @Param("end") Date end, @Param("status") Integer status);
    /** Existing paid-amount average: positive amount sum divided by all paid rows. */
    BigDecimal averageRiskPaidAmount(@Param("userId") Long userId, @Param("begin") Date begin, @Param("end") Date end);
}
