package com.codeying.service.impl;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.codeying.assembler.OrderAssembler;
import com.codeying.mapper.OrdersMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import com.codeying.common.page.PageData;
import com.codeying.constant.RedisKeys;
import com.codeying.dto.admin.order.OrderConditionQuery;
import com.codeying.dto.user.order.OrdersPaymentDTO;
import com.codeying.dto.user.order.OrdersSubmitDTO;
import com.codeying.dto.user.order.OrderHistoryQuery;
import com.codeying.entity.AddressBook;
import com.codeying.entity.OrderDetail;
import com.codeying.entity.OrderRiskResult;
import com.codeying.entity.Orders;
import com.codeying.entity.ShoppingCart;
import com.codeying.entity.User;
import com.codeying.exception.OrderBusinessException;
import com.codeying.exception.RateLimitException;
import com.codeying.properties.BaiduMapProperties;
import com.codeying.properties.ShopProperties;
import com.codeying.service.AddressBookService;
import com.codeying.service.AnalysisObservationService;
import com.codeying.service.OrderDetailService;
import com.codeying.service.OrderRiskService;
import com.codeying.service.OrdersApplicationService;
import com.codeying.service.OrdersService;
import com.codeying.service.SetmealService;
import com.codeying.service.ShoppingCartService;
import com.codeying.service.ShopStatusService;
import com.codeying.service.DishService;
import com.codeying.service.UserService;
import com.codeying.utils.BaiduMapUtil;
import com.codeying.vo.user.order.OrderPaymentVO;
import com.codeying.vo.user.order.OrderSubmitVO;
import com.codeying.vo.admin.order.OrderStatisticsVO;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.text.SimpleDateFormat;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * 订单应用服务实现。
 *
 * @author Endercloud
 */
@Service
public class OrdersApplicationServiceImpl implements OrdersApplicationService {

    private static final Logger log = LoggerFactory.getLogger(OrdersApplicationServiceImpl.class);
    private final OrderChargingPolicy charging;
    private final OrdersMapper ordersMapper;
    private final OrdersService ordersService;
    private final OrderDetailService orderDetailService;
    private final ShoppingCartService shoppingCartService;
    private final AddressBookService addressBookService;
    private final UserService userService;
    private final ShopProperties shopProperties;
    private final BaiduMapProperties baiduMapProperties;
    private final BaiduMapUtil baiduMapUtil;
    private final StringRedisTemplate stringRedisTemplate;
    private final AnalysisObservationService analysisObservationService;
    private final OrderRiskService orderRiskService;
    private final ShopStatusService shopStatusService;
    private static final Duration PAYMENT_WINDOW = Duration.ofMinutes(15);
    private final Clock clock;
    private final long expiryAfterId;

    public OrdersApplicationServiceImpl(
            OrdersService ordersService,
            OrderDetailService orderDetailService,
            DishService dishService,
            SetmealService setmealService,
            ShoppingCartService shoppingCartService,
            AddressBookService addressBookService,
            UserService userService,
            ShopProperties shopProperties,
            BaiduMapProperties baiduMapProperties,
            BaiduMapUtil baiduMapUtil,
            StringRedisTemplate stringRedisTemplate,
            AnalysisObservationService analysisObservationService,
            OrderRiskService orderRiskService,
            OrdersMapper ordersMapper,
            ShopStatusService shopStatusService,
            Clock clock,
            @Value("${order.payment-expiry.after-id:-1}") long expiryAfterId
    ) {
        this.charging = new OrderChargingPolicy(dishService, setmealService);
        this.ordersMapper = ordersMapper;
        this.ordersService = ordersService;
        this.orderDetailService = orderDetailService;
        this.shoppingCartService = shoppingCartService;
        this.addressBookService = addressBookService;
        this.userService = userService;
        this.shopProperties = shopProperties;
        this.baiduMapProperties = baiduMapProperties;
        this.baiduMapUtil = baiduMapUtil;
        this.stringRedisTemplate = stringRedisTemplate;
        this.analysisObservationService = analysisObservationService;
        this.orderRiskService = orderRiskService;
        this.shopStatusService = shopStatusService;
        this.clock = clock;
        this.expiryAfterId = expiryAfterId;
    }

    @Override
    public com.codeying.vo.user.order.OrderVO buildUserOrderVO(Orders order) {
        List<OrderDetail> details = listDetails(order.getId());
        return OrderAssembler.toUserVO(order, details);
    }

    @Override
    public com.codeying.vo.admin.order.OrderVO buildAdminOrderVO(Orders order) {
        List<OrderDetail> details = listDetails(order.getId());
        return OrderAssembler.toAdminVO(order, details);
    }

    private List<OrderDetail> listDetails(Long orderId) {
        return orderDetailService.listForOrder(orderId);
    }

    @Override
    @Transactional
    public OrderSubmitVO submit(Long userId, OrdersSubmitDTO body) {
        if (userId == null || userId <= 0 || body == null || body.getAddressBookId() == null || body.getAddressBookId() <= 0) {
            throw new OrderBusinessException("参数错误");
        }

        // Submit-time read only: a later Redis switch is not atomic with this SQL transaction.
        int shopStatus;
        try {
            shopStatus = shopStatusService.getStatus();
        } catch (RuntimeException e) {
            throw new OrderBusinessException("店铺状态读取失败，请稍后再试", e);
        }
        if (shopStatus == 0) throw new OrderBusinessException("店铺已打烊，暂时无法下单");

        List<ShoppingCart> carts = shoppingCartService.listForUser(userId);
        if (carts == null || carts.isEmpty()) throw new OrderBusinessException("购物车为空");

        AddressBook address = addressBookService.findOwned(userId, body.getAddressBookId());

        if (address == null || !userId.equals(address.getUserId())) throw new OrderBusinessException("地址不存在");
        User user = userService.getById(userId);
        if (user == null || !userId.equals(user.getId())) throw new OrderBusinessException("用户信息异常");
        // Re-read catalog at submission even if a caller already fetched a displayed cart.
        var charge = charging.price(userId, carts);
        carts = charge.items();
        int packAmount = charge.quantity();
        BigDecimal total = charge.total();

        Date now = Date.from(orderNow());
        Date estimatedDeliveryTime = calculateEstimatedDeliveryTime(address, now);

        Orders order = new Orders();
        order.setNumber(generateOrderNumber());
        order.setStatus(Orders.PENDING_PAYMENT);
        order.setUserId(userId);
        order.setAddressBookId(body.getAddressBookId());
        order.setOrderTime(now);
        order.setPayMethod(body.getPayMethod() == null ? 1 : body.getPayMethod());
        order.setPayStatus(Orders.UN_PAID);
        order.setAmount(total);
        order.setRemark(body.getRemark());
        order.setPhone(address.getPhone());
        order.setConsignee(address.getConsignee());
        order.setUserName(user.getName());
        order.setAddress(buildAddress(address));
        order.setEstimatedDeliveryTime(estimatedDeliveryTime);
        // Legacy reservation markers remain accepted, but every new order is immediate delivery.
        order.setDeliveryStatus(1);
        order.setPackAmount(packAmount);
        order.setTablewareNumber(body.getTablewareNumber());
        order.setTablewareStatus(body.getTablewareStatus() == null ? 0 : body.getTablewareStatus());

        if (!ordersService.save(order)) throw new OrderBusinessException("订单写入失败");

        List<OrderDetail> details = new ArrayList<>(carts.size());
        for (ShoppingCart c : carts) {
            OrderDetail d = new OrderDetail();
            d.setOrderId(order.getId());
            d.setName(c.getName());
            d.setImage(c.getImage());
            d.setDishId(c.getDishId());
            d.setSetmealId(c.getSetmealId());
            d.setDishFlavor(c.getDishFlavor());
            d.setNumber(c.getNumber());
            d.setAmount(c.getAmount());
            details.add(d);
        }
        if (!orderDetailService.saveBatch(details)) throw new OrderBusinessException("订单明细写入失败");
        // Finish every core write before optional Redis/risk side effects.
        if (shoppingCartService.clearForUser(userId) != carts.size()) throw new OrderBusinessException("购物车清理失败");
        analysisObservationService.recordRecommendationConversion(
                userId,
                order.getId(),
                carts.stream().map(ShoppingCart::getDishId).filter(id -> id != null && id > 0).distinct().toList()
        );
        orderRiskService.scoreOrder(order.getId(), "submit");

        OrderSubmitVO vo = new OrderSubmitVO();
        vo.setId(order.getId());
        vo.setOrderNumber(order.getNumber());
        vo.setOrderTime(order.getOrderTime());
        vo.setOrderAmount(order.getAmount());
        vo.setEstimatedDeliveryTime(order.getEstimatedDeliveryTime());
        return vo;
    }

    @Override
    @Transactional
    public OrderPaymentVO paymentMock(Long userId, OrdersPaymentDTO body) {
        if (userId == null || userId <= 0 || body == null || !StringUtils.hasText(body.getOrderNumber())) {
            throw new OrderBusinessException("参数错误");
        }

        Orders order = ordersMapper.findByNumberOwned(userId, body.getOrderNumber().trim());
        if (order == null) throw new OrderBusinessException("订单不存在");

        User user = userService.getById(userId);
        String openid = user == null ? null : user.getOpenid();
        if (!StringUtils.hasText(openid)) throw new OrderBusinessException("用户信息异常");

        payStoredOrder(order, userId);

        OrderPaymentVO vo = new OrderPaymentVO();
        vo.setTimeStamp(String.valueOf(clock.instant().getEpochSecond()));
        vo.setNonceStr("mock");
        vo.setPackageStr("prepay_id=mock");
        vo.setSignType("RSA");
        vo.setPaySign("mock");
        vo.setEstimatedDeliveryTime(order.getEstimatedDeliveryTime());
        return vo;
    }

    @Override
    @Transactional
    public void cancelByUser(Long userId, Long orderId) {
        if (userId == null || userId <= 0 || orderId == null || orderId <= 0) throw new OrderBusinessException("参数错误");
        Orders order = ordersMapper.findOwned(userId, orderId);
        if (order == null) throw new OrderBusinessException("订单不存在");
        Integer status = order.getStatus();
        if (status == null || (!Integer.valueOf(Orders.PENDING_PAYMENT).equals(status) && !Integer.valueOf(Orders.TO_BE_CONFIRMED).equals(status))) {
            throw new OrderBusinessException("当前订单状态不可取消");
        }
        Orders update = new Orders();
        update.setId(order.getId());
        update.setStatus(Orders.CANCELLED);
        update.setCancelReason("用户取消订单");
        update.setCancelTime(new Date());
        requireTransition(ordersMapper.transitionFrom(update, status, userId), "当前订单状态不可取消");
    }

    @Override
    @Transactional
    public void repetition(Long userId, Long orderId) {
        if (userId == null || userId <= 0 || orderId == null || orderId <= 0) throw new OrderBusinessException("参数错误");
        Orders order = ordersMapper.findOwned(userId, orderId);
        if (order == null || !userId.equals(order.getUserId())) throw new OrderBusinessException("订单不存在");

        List<OrderDetail> details = listDetails(orderId);
        if (details.isEmpty()) throw new OrderBusinessException("原订单没有商品，无法再来一单");

        shoppingCartService.clearForUser(userId);

        List<ShoppingCart> carts = new ArrayList<>(details.size());
        Date now = new Date();
        for (OrderDetail d : details) {
            ShoppingCart c = new ShoppingCart();
            c.setUserId(userId);
            c.setDishId(d.getDishId());
            c.setSetmealId(d.getSetmealId());
            c.setName(d.getName());
            c.setImage(d.getImage());
            c.setAmount(d.getAmount());
            c.setNumber(d.getNumber());
            c.setDishFlavor(d.getDishFlavor());
            c.setCreateTime(now);
            carts.add(c);
        }
        if (!shoppingCartService.saveBatch(carts)) {
            throw new OrderBusinessException("购物车写入失败");
        }
    }

    @Override
    public String estimatedDeliveryTime(Long userId, Long addressBookId) {
        if (userId == null || addressBookId == null) throw new OrderBusinessException("参数错误");
        AddressBook address = addressBookService.findOwned(userId, addressBookId);
        Date estimated = calculateEstimatedDeliveryTime(address, new Date());
        return new SimpleDateFormat("HH:mm").format(estimated);
    }

    @Override
    public void reminder(Long userId, Long orderId) {
        if (userId == null || userId <= 0 || orderId == null || orderId <= 0) throw new OrderBusinessException("参数错误");
        Orders order = ordersMapper.findOwned(userId, orderId);
        if (order == null) throw new OrderBusinessException("订单不存在");
        if (!Integer.valueOf(Orders.TO_BE_CONFIRMED).equals(order.getStatus())) {
            throw new OrderBusinessException("当前订单状态不可催单");
        }
        boolean allowed;
        try {
            allowed = Boolean.TRUE.equals(
                    stringRedisTemplate.opsForValue().setIfAbsent(
                            RedisKeys.orderReminderThrottleKey(userId, orderId),
                            "1",
                            60,
                            TimeUnit.SECONDS
                    )
            );
        } catch (Exception e) {
            allowed = true;
        }
        if (!allowed) throw new RateLimitException("操作过于频繁");
    }

    @Override
    public PageData<com.codeying.vo.user.order.OrderVO> historyOrders(Long userId, Integer page, Integer pageSize, Integer status) {
        if (userId == null || page == null || pageSize == null || page <= 0 || pageSize <= 0) {
            throw new OrderBusinessException("参数错误");
        }
        IPage<Orders> result = ordersMapper.findHistoryPage(new Page<>(page, pageSize), userId, status);
        List<com.codeying.vo.user.order.OrderVO> records = new ArrayList<>();
        for (Orders o : result.getRecords()) {
            records.add(buildUserOrderVO(o));
        }
        PageData<com.codeying.vo.user.order.OrderVO> data = new PageData<>();
        data.setTotal(result.getTotal());
        data.setRecords(records);
        return data;
    }

    @Override
    public PageData<com.codeying.vo.admin.order.OrderVO> adminConditionSearch(OrderConditionQuery query) {
        if (query == null || query.getPage() == null || query.getPageSize() == null || query.getPage() <= 0 || query.getPageSize() <= 0) {
            throw new OrderBusinessException("参数错误");
        }
        String riskLevel = StringUtils.hasText(query.getRiskLevel())
                ? query.getRiskLevel().trim().toUpperCase(java.util.Locale.ROOT) : null;
        IPage<Orders> result = ordersMapper.selectAdminConditionPage(
                new Page<>(query.getPage(), query.getPageSize()), query,
                query.beginDateTime(), query.endDateTime(), riskLevel);
        List<com.codeying.vo.admin.order.OrderVO> records = new ArrayList<>();
        for (Orders o : result.getRecords()) {
            records.add(buildAdminOrderVO(o));
        }
        enrichRiskFields(records);
        PageData<com.codeying.vo.admin.order.OrderVO> data = new PageData<>();
        data.setTotal(result.getTotal());
        data.setRecords(records);
        return data;
    }

    @Override
    public PageData<com.codeying.vo.user.order.OrderVO> historyOrders(Long userId, OrderHistoryQuery query) {
        if (query == null) {
            throw new OrderBusinessException("参数错误");
        }
        return historyOrders(userId, query.getPage(), query.getPageSize(), query.getStatus());
    }

    @Override
    public com.codeying.vo.admin.order.OrderVO adminOrderDetail(Long id) {
        if (id == null) throw new OrderBusinessException("参数错误");
        Orders orders = ordersService.getById(id);
        if (orders == null) throw new OrderBusinessException("订单不存在");
        com.codeying.vo.admin.order.OrderVO vo = buildAdminOrderVO(orders);
        enrichRiskFields(List.of(vo));
        return vo;
    }

    @Override
    public OrderStatisticsVO adminStatistics() {
        OrderStatisticsVO vo = new OrderStatisticsVO();
        vo.setToBeConfirmed(ordersMapper.countByStatus(Orders.TO_BE_CONFIRMED).intValue());
        vo.setConfirmed(ordersMapper.countByStatus(Orders.CONFIRMED).intValue());
        vo.setDeliveryInProgress(ordersMapper.countByStatus(Orders.DELIVERY_IN_PROGRESS).intValue());
        return vo;
    }

    @Override
    public com.codeying.vo.user.order.OrderVO orderDetail(Long userId, Long orderId) {
        if (userId == null || orderId == null) throw new OrderBusinessException("参数错误");
        Orders order = ordersMapper.findOwned(userId, orderId);
        if (order == null) throw new OrderBusinessException("订单不存在");
        return buildUserOrderVO(order);
    }

    private Date calculateEstimatedDeliveryTime(AddressBook address, Date now) {
        if (address == null || now == null) throw new OrderBusinessException("参数错误");
        String userFullAddress = buildAddress(address);
        int drivingMinutes;
        try {
            drivingMinutes = baiduMapUtil.checkAndGetDrivingMinutes(
                    shopProperties.getAddress(), userFullAddress, baiduMapProperties.getAk());
        } catch (IllegalStateException e) {
            throw new OrderBusinessException(e.getMessage(), e);
        }
        int preparationMinutes = 10;
        long totalMinutes = (long) preparationMinutes + (long) drivingMinutes;
        return new Date(now.getTime() + totalMinutes * 60_000L);
    }

    private String buildAddress(AddressBook address) {
        StringBuilder sb = new StringBuilder();
        if (StringUtils.hasText(address.getProvinceName())) sb.append(address.getProvinceName());
        if (StringUtils.hasText(address.getCityName())) sb.append(address.getCityName());
        if (StringUtils.hasText(address.getDistrictName())) sb.append(address.getDistrictName());
        if (StringUtils.hasText(address.getDetail())) sb.append(address.getDetail());
        return sb.toString();
    }

    private String generateOrderNumber() {
        return String.valueOf(System.currentTimeMillis());
    }

    @Override
    @Transactional
    public void markPaid(Long orderId) {
        requireId(orderId);
        Orders order = ordersService.getById(orderId);
        if (order == null) throw new OrderBusinessException("订单不存在");
        payStoredOrder(order, null);
    }

    // Both public entry points provide the proxy transaction; this shared step never
    // relies on self-invocation of @Transactional markPaid.
    private void payStoredOrder(Orders order, Long userId) {
        boolean limited = expiryAfterId >= 0 && order.getId() > expiryAfterId;
        if (limited) {
            // 排队等锁也可能跨过截止时间，拿到当前行后再读时钟。
            order = ordersMapper.lockForPayment(order.getId(), userId);
            if (order == null) throw new OrderBusinessException("订单不存在");
        }
        if (Integer.valueOf(Orders.PAID).equals(order.getPayStatus())
                && order.getStatus() != null && order.getStatus() >= Orders.TO_BE_CONFIRMED
                && order.getStatus() <= Orders.COMPLETED) {
            return; // Compatible mock response, no timestamp or risk side effects on retry.
        }
        if (!Integer.valueOf(Orders.PENDING_PAYMENT).equals(order.getStatus())) {
            throw new OrderBusinessException("当前订单状态不可支付");
        }
        Instant now = orderNow();
        if (limited && (order.getOrderTime() == null || !Integer.valueOf(Orders.UN_PAID).equals(order.getPayStatus())
                || !order.getOrderTime().toInstant().isAfter(now.minus(PAYMENT_WINDOW)))) {
            throw new OrderBusinessException("支付时间已到，请查看订单状态");
        }
        requireTransition(ordersMapper.payPending(order.getId(), userId, Date.from(now)), "当前订单状态不可支付");
        try {
            orderRiskService.scoreOrder(order.getId(), "paid");
        } catch (RuntimeException failure) {
            log.warn("Optional paid order risk scoring unavailable for orderId={}", order.getId(), failure);
        }
    }

    private Instant orderNow() {
        // orders.order_time 是秒级 DATETIME，提交、支付和到期使用同一精度。
        return clock.instant().truncatedTo(ChronoUnit.SECONDS);
    }

    @Override
    @Transactional
    public int expireUnpaidOrders() {
        if (expiryAfterId < 0) return 0;
        Instant now = orderNow();
        return ordersMapper.expireUnpaid(expiryAfterId, Date.from(now.minus(PAYMENT_WINDOW)), Date.from(now));
    }

    private void requireId(Long id) {
        if (id == null || id <= 0) throw new OrderBusinessException("参数错误");
    }

    private void requireReason(String reason) {
        if (!StringUtils.hasText(reason)) throw new OrderBusinessException("参数错误");
    }

    private void requireTransition(int affected, String message) {
        if (affected != 1) throw new OrderBusinessException(message);
    }

    private void enrichRiskFields(List<com.codeying.vo.admin.order.OrderVO> records) {
        if (records == null || records.isEmpty()) {
            return;
        }
        List<Long> orderIds = records.stream().map(com.codeying.vo.admin.order.OrderVO::getId).toList();
        Map<Long, OrderRiskResult> riskMap;
        try {
            riskMap = orderRiskService.findLatestByOrderIds(orderIds);
        } catch (RuntimeException failure) {
            log.warn("Optional order risk lookup unavailable for orderIds={}", orderIds, failure);
            riskMap = Map.of();
        }
        Map<Long, String> decisions;
        try {
            decisions = orderRiskService.findLatestFeedbackDecisions(orderIds);
        } catch (RuntimeException failure) {
            log.warn("Optional feedback lookup unavailable for orderIds={}", orderIds, failure);
            decisions = null;
        }
        for (com.codeying.vo.admin.order.OrderVO vo : records) {
            OrderRiskResult riskResult = riskMap.get(vo.getId());
            if (decisions != null) {
                String decision = decisions.get(vo.getId());
                if (decision == null && riskResult != null) decision = riskResult.getDecisionStatus();
                vo.setDecisionStatus(StringUtils.hasText(decision) ? decision.toUpperCase(Locale.ROOT) : "PENDING");
            }
            try {
                if (riskResult == null) {
                    markRiskUnavailable(vo);
                    continue;
                }
                // Assemble optional reason before publishing any risk fields.
                String reason = orderRiskService.summarizeReason(riskResult);
                vo.setRiskScore(riskResult.getRiskScore());
                vo.setRiskLevel(riskResult.getRiskLevel());
                vo.setModelVersion(riskResult.getModelVersion());
                vo.setRiskReasons(reason);
            } catch (RuntimeException failure) {
                log.warn("Optional order risk assembly unavailable for orderId={}", vo.getId(), failure);
                markRiskUnavailable(vo);
            }
        }
    }

    private void markRiskUnavailable(com.codeying.vo.admin.order.OrderVO vo) {
        vo.setRiskScore(null);
        vo.setRiskLevel("UNAVAILABLE");
        vo.setModelVersion(null);
        vo.setRiskReasons("风险结果暂不可用，请稍后重试");
    }

    @Override
    @Transactional
    public void confirm(Long id) {
        requireId(id);
        Orders orders = ordersService.getById(id);
        if (orders == null || !Integer.valueOf(Orders.TO_BE_CONFIRMED).equals(orders.getStatus())) {
            throw new OrderBusinessException("当前订单状态不可接单");
        }
        Orders update = new Orders();
        update.setId(id);
        update.setStatus(Orders.CONFIRMED);
        requireTransition(ordersMapper.transitionFrom(update, orders.getStatus(), null), "当前订单状态不可接单");
    }

    @Override
    @Transactional
    public void reject(Long id, String reason) {
        requireId(id);
        requireReason(reason);
        Orders orders = ordersService.getById(id);
        if (orders == null || !Integer.valueOf(Orders.TO_BE_CONFIRMED).equals(orders.getStatus())) {
            throw new OrderBusinessException("当前订单状态不可拒单");
        }
        Orders update = new Orders();
        update.setId(id);
        update.setStatus(Orders.CANCELLED);
        update.setRejectionReason(reason.trim());
        update.setCancelTime(new Date());
        requireTransition(ordersMapper.transitionFrom(update, orders.getStatus(), null), "当前订单状态不可拒单");
    }

    @Override
    @Transactional
    public void cancelByAdmin(Long id, String reason) {
        requireId(id);
        requireReason(reason);
        Orders orders = ordersService.getById(id);
        if (orders == null) throw new OrderBusinessException("订单不存在");
        Integer s = orders.getStatus();
        boolean allowed = Integer.valueOf(Orders.PENDING_PAYMENT).equals(s)
                || Integer.valueOf(Orders.TO_BE_CONFIRMED).equals(s)
                || Integer.valueOf(Orders.CONFIRMED).equals(s);
        if (!allowed) throw new OrderBusinessException("当前订单状态不可取消");
        Orders update = new Orders();
        update.setId(id);
        update.setStatus(Orders.CANCELLED);
        update.setCancelReason(reason.trim());
        update.setCancelTime(new Date());
        requireTransition(ordersMapper.transitionFrom(update, orders.getStatus(), null), "当前订单状态不可取消");
    }

    @Override
    @Transactional
    public void deliver(Long id) {
        requireId(id);
        Orders orders = ordersService.getById(id);
        if (orders == null || !Integer.valueOf(Orders.CONFIRMED).equals(orders.getStatus())) {
            throw new OrderBusinessException("当前订单状态不可派送");
        }
        Orders update = new Orders();
        update.setId(id);
        update.setStatus(Orders.DELIVERY_IN_PROGRESS);
        requireTransition(ordersMapper.transitionFrom(update, orders.getStatus(), null), "当前订单状态不可派送");
    }

    @Override
    @Transactional
    public void complete(Long id) {
        requireId(id);
        Orders orders = ordersService.getById(id);
        if (orders == null || !Integer.valueOf(Orders.DELIVERY_IN_PROGRESS).equals(orders.getStatus())) {
            throw new OrderBusinessException("当前订单状态不可完成");
        }
        Orders update = new Orders();
        update.setId(id);
        update.setStatus(Orders.COMPLETED);
        update.setDeliveryTime(new Date());
        requireTransition(ordersMapper.transitionFrom(update, orders.getStatus(), null), "当前订单状态不可完成");
    }
}
