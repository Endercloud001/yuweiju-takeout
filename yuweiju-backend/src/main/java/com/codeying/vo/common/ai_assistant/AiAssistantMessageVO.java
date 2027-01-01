package com.codeying.vo.common.ai_assistant;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Data;

import java.util.Date;
import java.util.List;

/**
 * AI 助手消息 VO。
 *
 * @author Endercloud
 */
@Data
public class AiAssistantMessageVO {
    /** Primary key id. */
    private Long id;
    /** sessionId identifier. */
    private Long sessionId;
    /** senderType field. */
    private Integer senderType;
    /** senderId identifier. */
    private Long senderId;
    /** content field. */
    private String content;
    /** intent field. */
    private String intent;
    /** metadata field. */
    private String metadata;
    /** Time value. */
    private Date createTime;
    /** 顾客重看推荐时仍在售的菜品，原文和元数据保持不变。 */
    @JsonInclude(JsonInclude.Include.NON_EMPTY)
    private List<AiAssistantDishCardVO> dishes;
}

