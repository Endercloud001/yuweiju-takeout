package com.codeying;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.context.annotation.Bean;
import java.time.Clock;

/**
 * 启动类
 *
 * @author Endercloudsele
 */
@SpringBootApplication
@ConfigurationPropertiesScan("com.codeying")
@MapperScan("com.codeying.mapper")
@EnableScheduling
public class App {
    @Bean
    Clock orderClock() {
        return Clock.systemUTC();
    }

    public static void main(String[] args) {
        System.setProperty("java.net.preferIPv4Stack", "true");
        SpringApplication.run(App.class,args);
    }
}
