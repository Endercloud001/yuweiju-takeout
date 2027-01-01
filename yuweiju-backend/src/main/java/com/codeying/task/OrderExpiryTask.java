package com.codeying.task;

import com.codeying.service.OrdersApplicationService;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "order.payment-expiry.after-id")
public class OrderExpiryTask {
    private final OrdersApplicationService orders;

    @Scheduled(fixedDelayString = "${order.payment-expiry.interval-ms:30000}",
            initialDelayString = "${order.payment-expiry.initial-delay-ms:30000}")
    public void expireUnpaidOrders() {
        orders.expireUnpaidOrders();
    }
}
