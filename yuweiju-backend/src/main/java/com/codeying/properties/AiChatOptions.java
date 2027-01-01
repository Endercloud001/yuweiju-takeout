package com.codeying.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.util.StringUtils;

/** 新会话和模型请求共用同一组配置。 */
@ConfigurationProperties("spring.ai.openai.chat.options")
public record AiChatOptions(String model, @DefaultValue("0.7") double temperature,
                            @DefaultValue("512") int maxTokens) {
    public AiChatOptions {
        model = StringUtils.hasText(model) ? model.trim() : "deepseek-chat";
    }
}
