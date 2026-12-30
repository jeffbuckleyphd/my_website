// Jeffrey Buckley's CV. The PDF, PDF.js and the worker are all served by this site.
(() => {
  "use strict";
  const assets = new URL(".", document.currentScript.src);
  const el = key => document.getElementById("cv-" + key);
  const file = el("download").href;
  const reader = el("reader"), stage = el("stage"), paper = el("paper");
  const number = el("number"), expand = el("expand"), zoom = el("zoom");
  const narrow = matchMedia("(max-width: 699.98px)");
  let pdfjs, pdf, current = 1, revision = 0, renderTask, resize;
  let usingNative = false;

  // A file opened directly from Windows cannot fetch a neighbouring PDF with JavaScript.
  // Leave the two normal PDF links available even when there is no embedded PDF reader.
  function nativeView() {
    if (usingNative) return;
    usingNative = true;
    revision++;
    resize?.disconnect();
    reader.classList.remove("cv-enlarged");
    reader.classList.add("cv-native");
    el("pages").hidden = zoom.hidden = true;
    paper.removeAttribute("aria-busy");
    // Avoid starting a download just by visiting on browsers without a PDF plug-in.
    if (navigator.pdfViewerEnabled === false) {
      const open = document.createElement("a");
      open.href = file;
      open.target = "_blank";
      open.rel = "noopener";
      open.textContent = "Open Jeffrey Buckley’s CV as a PDF";
      open.className = "cv-direct";
      paper.replaceChildren(open);
      el("status").textContent = "Open the PDF directly to read the CV.";
      return;
    }
    const frame = document.createElement("iframe");
    frame.title = "Curriculum vitae of Jeffrey Buckley, PhD";
    frame.src = file + "#page=" + current;
    paper.replaceChildren(frame);
    el("status").textContent = "The CV is available in your browser’s PDF reader.";
  }

  // Keep the document's own links clickable at each preview size.
  async function annotations(page, viewport) {
    const layer = document.createElement("div");
    layer.className = "cv-annotations";
    for (const a of await page.getAnnotations({intent: "display"})) {
      if (a.subtype !== "Link" || !a.rect) continue;
      const link = document.createElement("a");
      if (a.url && /^(https?:|mailto:|tel:)/i.test(a.url)) {
        link.href = a.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.setAttribute("aria-label", a.url.replace(/^(https?:\/\/|mailto:|tel:)/i, ""));
      } else if (a.dest) {
        try {
          const dest = typeof a.dest === "string" ? await pdf.getDestination(a.dest) : a.dest;
          if (!dest) continue;
          const n = 1 + (Number.isInteger(dest[0]) ? dest[0] : await pdf.getPageIndex(dest[0]));
          link.href = file + "#page=" + n;
          link.setAttribute("aria-label", "Go to page " + n);
          link.addEventListener("click", event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            stage.focus({preventScroll: true});
            go(n);
          });
        } catch { continue; }
      } else continue;
      const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(a.rect);
      Object.assign(link.style, {
        left: Math.min(x1, x2) / viewport.width * 100 + "%",
        top: Math.min(y1, y2) / viewport.height * 100 + "%",
        width: Math.abs(x2 - x1) / viewport.width * 100 + "%",
        height: Math.abs(y2 - y1) / viewport.height * 100 + "%"
      });
      layer.append(link);
    }
    return layer;
  }

  async function selectableText(page, viewport) {
    const container = document.createElement("div");
    container.className = "cv-text";
    container.style.setProperty("--total-scale-factor", viewport.scale);
    const text = new pdfjs.TextLayer({textContentSource: page.streamTextContent(), container, viewport});
    await text.render();
    return container;
  }

  // Render only the selected page. Ignore stale results after rapid clicks or resizes.
  async function draw() {
    if (usingNative) return;
    const run = ++revision, n = current;
    renderTask?.cancel();
    paper.setAttribute("aria-busy", "true");
    try {
      const page = await pdf.getPage(n);
      if (run !== revision) return;
      const width = paper.getBoundingClientRect().width;
      if (!width) return;
      const viewport = page.getViewport({scale: width / page.getViewport({scale: 1}).width});
      const ratio = Math.min(3, Math.max(1.6, window.devicePixelRatio || 1),
                             Math.sqrt(5200000 / (width * viewport.height)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(ratio * viewport.width);
      canvas.height = Math.round(ratio * viewport.height);
      canvas.setAttribute("aria-hidden", "true");
      renderTask = page.render({
        canvasContext: canvas.getContext("2d", {alpha: false}),
        viewport, transform: [ratio, 0, 0, ratio, 0, 0]
      });
      const [, text, links] = await Promise.all([
        renderTask.promise, selectableText(page, viewport).catch(() => null),
        annotations(page, viewport).catch(() => null)
      ]);
      if (run !== revision) return;
      renderTask = null;
      paper.style.aspectRatio = viewport.width + " / " + viewport.height;
      paper.replaceChildren(...[canvas, text, links].filter(Boolean));
      paper.removeAttribute("aria-busy");
      paper.dataset.page = n;
      el("status").textContent = `Page ${n} of ${pdf.numPages}`;
    } catch (error) {
      if (run === revision) nativeView();
    }
  }

  function go(value, move = true) {
    const n = Math.min(pdf.numPages, Math.max(1, value));
    number.value = String(n);
    if (move && current === n) return;
    current = n;
    el("prev").disabled = n === 1;
    el("next").disabled = n === pdf.numPages;
    el("open").href = expand.href = file + "#page=" + n;
    if (move) {
      if (document.fullscreenElement === reader) reader.scrollTop = 0;
      else if (reader.getBoundingClientRect().top < 0) {
        reader.scrollIntoView({block: "start", behavior: "instant"});
      }
      stage.scrollLeft = 0;
    }
    draw();
  }

  function setZoom(on) {
    reader.classList.toggle("cv-enlarged", on);
    zoom.setAttribute("aria-label", zoom.title = on ? "Fit page to width" : "Zoom in");
    zoom.firstElementChild.className = on ? "bi bi-zoom-out" : "bi bi-zoom-in";
    stage.scrollLeft = on ? Math.round(paper.clientWidth * .065) : 0;
  }

  function wireControls() {
    const count = pdf.numPages;
    el("count").textContent = ` · ${count} ${count === 1 ? "page" : "pages"}`;
    el("total").textContent = "of " + count;
    number.title = "Go to page (1 to " + count + ")";
    number.maxLength = Math.max(3, String(count).length);
    el("pages").hidden = zoom.hidden = false;
    el("prev").addEventListener("click", () => go(current - 1));
    el("next").addEventListener("click", () => go(current + 1));
    number.addEventListener("focus", () => number.select());
    number.addEventListener("click", () => number.select());
    number.addEventListener("keydown", event => {
      if (event.key === "Escape") number.value = current;
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        number.blur();
      }
    });
    number.addEventListener("blur", () => {
      const value = number.value.trim();
      go(/^\d+$/.test(value) ? Number(value) : current);
    });
    stage.tabIndex = 0;
    stage.setAttribute("role", "group");
    stage.setAttribute("aria-label", "CV preview. Use the left and right arrow keys to change pages.");
    reader.addEventListener("keydown", event => {
      if (event.target === number || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (reader.classList.contains("cv-enlarged") && event.target === stage) return;
      const target = {ArrowLeft: current - 1, ArrowRight: current + 1, Home: 1, End: count}[event.key];
      if (!Number.isInteger(target)) return;
      event.preventDefault();
      go(target);
    });
    zoom.addEventListener("click", () => setZoom(!reader.classList.contains("cv-enlarged")));
    narrow.addEventListener("change", () => setZoom(false));
    if (document.fullscreenEnabled && reader.requestFullscreen) {
      expand.querySelector("span").textContent = "Open full screen";
      el("exit").hidden = false;
      expand.addEventListener("click", async event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        try {
          await reader.requestFullscreen();
          el("exit").focus({preventScroll: true});
        } catch {
          location.assign(expand.href);
        }
      });
      el("exit").addEventListener("click", () => document.exitFullscreen());
      document.addEventListener("fullscreenchange", () => {
        if (!document.fullscreenElement) expand.focus({preventScroll: true});
      });
    }
    let previousWidth = paper.clientWidth, timer;
    resize = new ResizeObserver(() => {
      if (paper.clientWidth === previousWidth) return;
      previousWidth = paper.clientWidth;
      clearTimeout(timer);
      timer = setTimeout(draw, 100);
    });
    resize.observe(paper);
  }

  async function start() {
    if (location.protocol === "file:" || !window.ResizeObserver) return nativeView();
    paper.querySelector(".cv-message").textContent = "Loading CV…";
    const [library, response] = await Promise.all([
      import(new URL("pdf.min.js", assets).href),
      fetch(file, {cache: "no-cache"})
    ]);
    if (!response.ok) throw new Error("CV not available");
    pdfjs = library;
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.js", assets).href;
    pdf = await pdfjs.getDocument({data: await response.arrayBuffer(), isEvalSupported: false, useWasm: false}).promise;
    wireControls();
    go(1, false);
  }
  start().catch(nativeView);
})();
