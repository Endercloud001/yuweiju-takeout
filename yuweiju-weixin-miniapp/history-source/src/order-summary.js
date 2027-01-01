import { dependencies } from './legacy.js';
import { remainingMs } from './payment-time.js';

const { tools } = dependencies();

export default {
  methods: {
    numes(list) {
      return { count: (list || []).reduce((count, item) => count + Number(item.number), 0) };
    },
    statusWord(status, remaining) {
      if (status === 1) return remaining > 0 ? '待付款' : '支付时间已到';
      return tools.statusWord(status);
    },
    getOvertime(time) { return remainingMs(time); }
  }
};
