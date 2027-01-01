package com.codeying.vo.common.ai_assistant;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Data;

import java.util.List;

/**
 * AI 助手发送消息响应体。
 *
 * @author Endercloud
 */
@Data
public class AiAssistantSendReplyVO {
    /** reply field. */
    private String reply;
    /** dishes field. */
    private List<AiAssistantDishCardVO> dishes;
    /** action field. */
    private String action;
    /** payload field. */
    private Object payload;
    /** 用户输入或系统换菜请求的消息主键。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Long userMessageId;
    /** 同轮助手回复的消息主键。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Long assistantMessageId;
}

