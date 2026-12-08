// Loads interactive pieces on demand: <figure class="widget" data-widget="name"> gets widgets/<name>.js.
{
  const loaded = new Map();
  function load(name) {
    if (!loaded.has(name)) loaded.set(name, new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = `widgets/${name}.js`;
      s.onload = () => (window.SEL_WIDGET_DEFS?.[name] ? res(window.SEL_WIDGET_DEFS[name]) : rej(new Error(name)));
      s.onerror = () => { loaded.delete(name); rej(new Error(name)); };
      document.head.append(s);
    }));
    return loaded.get(name);
  }
  const cleanups = [];
  window.SEL_WIDGETS = {
    cleanup() { while (cleanups.length) { try { cleanups.pop()(); } catch {} } },
    // ctx: helpers from the app (esc, routeOf, titleOf, store, loadData)
    async mount(container, ctx) {
      this.cleanup();
      for (const fig of container.querySelectorAll("figure.widget[data-widget]")) {
        const body = fig.querySelector(".widget-body");
        try {
          const [def, data] = await Promise.all([load(fig.dataset.widget), fig.dataset.data ? ctx.loadData(`widget-${fig.dataset.data}`) : null]);
          body.innerHTML = "";
          const stop = def(body, { ...ctx, data });
          if (typeof stop === "function") cleanups.push(stop);
        } catch {
          body.innerHTML = `<p class="loading">This interactive piece couldn't load. The article text covers the same ground.</p>`;
        }
      }
      for (const box of container.querySelectorAll("[data-quiz]")) {
        try {
          const [def, data] = await Promise.all([load("quiz"), ctx.loadData(`quiz-m${String(box.dataset.quiz).padStart(2, "0")}`)]);
          def(box, { ...ctx, data: { ...data, module: +box.dataset.quiz } });
        } catch { box.innerHTML = `<p class="loading">The exercise couldn't load.</p>`; }
      }
    },
  };
}
