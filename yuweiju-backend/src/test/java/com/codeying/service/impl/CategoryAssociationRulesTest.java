package com.codeying.service.impl;

import com.codeying.dto.admin.category.CategoryDTO;
import com.codeying.entity.Category;
import com.codeying.exception.CategoryBusinessException;
import com.codeying.service.CategoryService;
import com.codeying.service.DishService;
import com.codeying.service.SetmealService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** 分类改类型和删除时的关联保护。 */
class CategoryAssociationRulesTest {
    private final CategoryService categories = mock(CategoryService.class);
    private final DishService dishes = mock(DishService.class);
    private final SetmealService meals = mock(SetmealService.class);
    private final CategoryApplicationServiceImpl app = new CategoryApplicationServiceImpl(categories, dishes, meals);

    private CategoryDTO fixture(int type, long dishCount, long mealCount) {
        var category = new Category(); category.setId(10L); category.setType(type);
        when(categories.findByIdForUpdate(10L)).thenReturn(category);
        when(dishes.countByCategory(10L)).thenReturn(dishCount);
        when(meals.countByCategory(10L)).thenReturn(mealCount);
        var body = new CategoryDTO(); body.setId(10L); body.setName("新名称"); body.setSort(9); body.setType(type);
        return body;
    }

    @ParameterizedTest
    @CsvSource({"1,1,0", "2,1,0", "1,0,1", "2,0,1", "1,1,1", "2,1,1"})
    void eitherAssociationBlocksTypeChangeAndDeletionIncludingHistoricalMismatch(int type, long dishCount, long mealCount) {
        var body = fixture(type, dishCount, mealCount); body.setType(3 - type);
        assertThrows(CategoryBusinessException.class, () -> app.update(1L, body));
        assertThrows(CategoryBusinessException.class, () -> app.delete(1L, 10L));
        verify(categories, never()).updateById(any(Category.class));
        verify(categories, never()).removeById(10L);
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 2})
    void unassociatedAcceptsBothLegalTypeTransitionsAndDeletion(int type) {
        var body = fixture(type, 0, 0); body.setType(3 - type);
        var order = inOrder(categories, dishes, meals);
        app.update(1L, body);
        order.verify(categories).findByIdForUpdate(10L);
        order.verify(dishes).countByCategory(10L);
        order.verify(meals).countByCategory(10L);
        order.verify(categories).updateById(argThat((Category c) -> c.getType() == 3 - type
                && "新名称".equals(c.getName()) && c.getSort() == 9));
        app.delete(1L, 10L);
        order.verify(categories).findByIdForUpdate(10L);
        order.verify(dishes).countByCategory(10L);
        order.verify(meals).countByCategory(10L);
        order.verify(categories).removeById(10L);
        verify(categories, never()).getById(10L);
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 2})
    void associatedStillAcceptsSameTypeAndOmittedTypeNameSortEdits(int type) {
        var body = fixture(type, 1, 1);
        app.update(1L, body);
        body.setType(null);
        app.update(1L, body);
        verify(categories, times(2)).updateById(argThat((Category c) -> "新名称".equals(c.getName()) && c.getSort() == 9));
    }

    @ParameterizedTest
    @ValueSource(ints = {-1, 0, 3})
    void invalidTypeRefusedForUnassociatedCategory(int type) {
        var body = fixture(1, 0, 0); body.setType(type);
        assertThrows(CategoryBusinessException.class, () -> app.update(1L, body));
        verify(categories, never()).updateById(any(Category.class));
    }

    @Test
    void nullAndMissingRequestsRemainRefused() {
        assertThrows(CategoryBusinessException.class, () -> app.update(1L, null));
        assertThrows(CategoryBusinessException.class, () -> app.delete(null, 10L));
        assertThrows(CategoryBusinessException.class, () -> app.delete(1L, 10L));
        verify(categories, never()).removeById(any(Long.class));
    }
}
