function flavorGroupsFor(dish) {
  const groups = Array.isArray(dish.flavorGroups) ? dish.flavorGroups : []
  const valid = groups.filter(group => Array.isArray(group?.values) && group.values.length)
  if (valid.length) return valid
  const values = Array.isArray(dish.flavors) ? dish.flavors : []
  return values.length ? [{ name: '口味', values }] : []
}

Component({
  properties: {
    dish: {
      type: Object,
      value: null,
    },
    added: {
      type: Boolean,
      value: false,
    },
  },
  data: {
    flavorGroups: [],
    selectedFlavors: [],
    quantity: 1,
    locked: false,
    progress: '',
    actionLabel: '加入购物车',
  },
  observers: {
    dish(dish) {
      const sameDish = dish?.dishId != null && dish.dishId === this._dishId
      this._dishId = dish?.dishId
      if (!dish) return
      const confirmed = dish.confirmed || 0
      const locked = !!(dish.busy || confirmed || dish.uncertain)
      const quantity = sameDish && !locked ? this.data.quantity : Math.max(1, Math.min(10, Number(dish.quantity) || 1))
      // 草稿跟随菜单组序。已提交的口味串是购物车核对依据，菜单刷新时不能重排。
      const flavorGroups = sameDish && locked ? this.data.flavorGroups : flavorGroupsFor(dish)
      const selectedFlavors = locked && Array.isArray(dish.selectedFlavors)
        ? dish.selectedFlavors
        : flavorGroups.map(({ name, values }, index) => {
            const previous = this.data.flavorGroups.findIndex(group => group.name === name)
            const initial = dish.selectedFlavors?.[index] || dish.selectedFlavor
            const value = sameDish ? this.data.selectedFlavors[previous] : initial
            return values.includes(value) ? value : values[0]
          })
      let progress = confirmed ? `已加 ${confirmed} 份` : ''
      if (dish.uncertain) progress += progress ? '，下一份待核对' : '加购结果待核对'
      let actionLabel = '加入购物车'
      if (dish.busy) actionLabel = '处理中…'
      else if (dish.uncertain) actionLabel = '核对购物车'
      else if (confirmed) actionLabel = `补加剩余 ${quantity - confirmed} 份`
      this.setData({ flavorGroups, selectedFlavors, quantity, locked, progress, actionLabel })
    },
  },
  methods: {
    onFlavorTap(e) {
      if (this.properties.added || this.data.locked) return
      const { group = 0, flavor } = e.currentTarget.dataset
      if (!this.data.flavorGroups[group]?.values.includes(flavor)) return
      const selectedFlavors = this.data.selectedFlavors.slice()
      selectedFlavors[group] = flavor
      this.setData({ selectedFlavors })
    },
    onMinusTap() {
      if (this.properties.added || this.data.locked) return
      const quantity = Math.max(1, (this.data.quantity || 1) - 1)
      this.setData({ quantity })
    },
    onPlusTap() {
      if (this.properties.added || this.data.locked) return
      const quantity = Math.min(10, (this.data.quantity || 1) + 1)
      this.setData({ quantity })
    },
    onAddTap() {
      const { dish, added } = this.properties
      if (!dish || added || dish.busy) return
      const { selectedFlavors, quantity } = this.data
      this.triggerEvent('add', { dish, selectedFlavors, flavor: selectedFlavors.join(','), quantity })
    },
    onCancelTap() {
      const { dish, added } = this.properties
      if (!dish || added || dish.busy) return
      this.triggerEvent('cancel', { dish })
    },
  },
})
