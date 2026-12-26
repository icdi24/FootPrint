const { data, onShow, onUnload, ...methods } = require('../../utils/wish-controller')({ embedded: true });

Component({
  data,
  methods,
  observers: {
    swipeId(id) {
      const open = !!id;
      if (open === !!this.swipeOpen) return;
      this.swipeOpen = open;
      this.triggerEvent('swipechange', { open });
    },
  },
  lifetimes: {
    attached() { onShow?.call(this); },
    detached() { onUnload?.call(this); },
  },
  pageLifetimes: {
    show() { onShow?.call(this); },
  },
});
