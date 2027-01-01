package com.codeying.vo.common.ai_assistant;

import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

/**
 * AI 推荐菜品卡片数据。
 *
 * @author Endercloud
 */
@Data
public class AiAssistantDishCardVO {
    /** dishId identifier. */
    private Long dishId;
    /** Display name. */
    private String name;
    /** Amount value. */
    private BigDecimal price;
    /** imageUrl field. */
    private String imageUrl;
    /** 旧版卡片使用的去重选项。 */
    private List<String> flavors;
    /** 按菜单顺序逐组选择，旧卡片可能没有该字段。 */
    private List<FlavorGroup> flavorGroups;

    public record FlavorGroup(String name, List<String> values) {}
}

