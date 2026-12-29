
/* Shared student view. Only the encrypted module package is fetched.
   The password is read locally, outside a form, and never saved by this script. */
(() => {
  "use strict";
  const page = document.getElementById("jb-module");
  if (!page) return;
  const byId = id => document.getElementById(id);
  const moduleId = page.dataset.module;
  const fileName = `${moduleId}-materials.json`;
  const panel = byId("student-materials");
  const controls = byId("module-controls");
  const input = byId("module-password");
  const toggle = byId("show-password");
  const enter = byId("view-materials");
  const status = byId("module-message");
  const overview = byId("public-module");
  const view = byId("student-zone");
  const intro = byId("module-description");
  const originalIntro = intro.textContent;
  const normalTitle = document.title;
  const small = matchMedia("(max-width: 959.98px)");
  const urls = [];
  let generation = 0;
  let localFile;

  // Quarto doesn't always mark a navbar section as active on its child pages.
  const teaching = document.querySelector('#quarto-header .nav-link[href*="teaching/"]');
  if (teaching && !teaching.classList.contains("active")) {
    teaching.classList.add("active");
    teaching.setAttribute("aria-current", "location");
  }
  panel.open = !small.matches || location.hash === "#student-materials";
  small.addEventListener("change", () => {
    if (!small.matches) panel.open = true;
  });
  function showPassword(show) {
    input.type = show ? "text" : "password";
    toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    toggle.querySelector(".bi").className = show ? "bi bi-eye-slash" : "bi bi-eye";
  }
  function forget() {
    input.value = "";
    showPassword(false);
    status.textContent = "";
    status.removeAttribute("aria-busy");
    input.removeAttribute("aria-invalid");
  }
  function clearView() {
    generation++;
    forget();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
    view.hidden = true;
    view.replaceChildren();
    intro.textContent = originalIntro;
    document.title = normalTitle;
    overview.hidden = false;
    enter.disabled = false;
    input.disabled = false;
  }
  function returnToSlides() {
    clearView();
    if (small.matches) panel.open = false;
    const heading = byId("seminar-slides");
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:"start"});
  }
  window.addEventListener("pagehide", clearView);
  window.addEventListener("pageshow", e => { if (e.persisted) clearView(); });
  window.addEventListener("hashchange", () => {
    if (location.hash === "#student-materials") {
      clearView();
      panel.open = true;
      panel.scrollIntoView({block:"start"});
    } else if (!view.hidden) clearView();
  });
  panel.addEventListener("toggle", () => {
    if (!panel.open && view.hidden) clearView();
  });

  function element(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function icon(name) {
    const node = element("i", `bi bi-${name}`);
    node.setAttribute("aria-hidden", "true");
    return node;
  }
  function lockButton(back) {
    const button = element("button", back ? "md-link md-return" : "md-link");
    button.type = "button";
    if (back) button.append(icon("arrow-left"),element("span", "", "Public seminar slides"));
    else button.append(element("span", "", "Lock materials"), icon("lock"));
    button.addEventListener("click", returnToSlides);
    return button;
  }
  function unpack(base64) {
    if (typeof base64 !== "string") throw new Error("Missing file data");
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(base64);
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i=0; i<raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  const types = {
    pdf: ["PDF", "application/pdf"],
    docx: ["Word document · DOCX", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]
  };
  function documentRow(item, id, label) {
    const row = element(item ? "a" : "div", "md-file");
    const text = element("div");
    text.append(element("strong", "", label));
    row.append(icon("file-earmark-text"), text);
    if (!item) {
      text.append(element("small", "", "Not posted yet"));
      return row;
    }
    if (!Object.hasOwn(types, item.ext)) throw new Error("Unsupported document");
    const [format, mime] = types[item.ext];
    const blob = new Blob([unpack(item.bytes)], {type:mime});
    const url = URL.createObjectURL(blob);
    urls.push(url);
    row.href = url;
    row.download = `${moduleId}-${id}.${item.ext}`;
    row.setAttribute("aria-label", `Download ${label}, ${format}`);
    text.append(element("small", "", format));
    row.append(icon("download"));
    return row;
  }

  function display(payload) {
    if (payload.module !== moduleId || !payload.files) throw new Error("Different module");
    const bar = element("div", "md-bar");
    const title = element("h2");
    title.id = "zone-title";
    title.tabIndex = -1;
    title.append(icon("unlock"), document.createTextNode("Student materials"));
    bar.append(title, lockButton(false));
    const columns = element("div", "md-columns");
    const assignments = element("section");
    const sketches = element("section");
    assignments.append(element("h3", "", "Assignment details"));
    if (payload.note) assignments.append(element("p","md-note",payload.note));
    for (const [id,label] of [["brief","Assignment brief"],["template","Assignment template"],["criteria","Assessment criteria"]]) {
      assignments.append(documentRow(payload.files[id],id,label));
    }
    assignments.append(lockButton(true));
    sketches.append(element("h3","","Class sketches"),element("p","md-note","No class sketches have been posted yet."));
    columns.append(assignments,sketches);
    view.replaceChildren(bar,columns);
    overview.hidden = true;
    view.hidden = false;
    intro.textContent = "Assignment details, the submission template and sketches from our seminars.";
    document.title = "Student materials | " + normalTitle;
    title.focus({preventScroll:true});
    window.scrollTo({top:0, behavior:"instant"});
  }

  // The key stays in this operation. Package v1 uses fresh salt and IV on every save.
  async function decrypt(box, passphrase) {
    const utf8 = new TextEncoder();
    const salt = unpack(box.salt);
    const iv = unpack(box.iv);
    if (salt.length !== 16 || iv.length !== 12) throw new Error("Unexpected package");
    const base = await crypto.subtle.importKey("raw", utf8.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({
      name:"PBKDF2", iterations:600000, hash:"SHA-256", salt
    }, base, {name:"AES-GCM", length:256}, false, ["decrypt"]);
    const bytes = await crypto.subtle.decrypt({
      name:"AES-GCM", iv, additionalData:utf8.encode("jb-student-v1/" + moduleId)
    }, key, unpack(box.data));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async function unlock() {
    if (enter.disabled) return;
    if (!input.value) {
      status.textContent = "Enter the module password.";
      input.focus();
      return;
    }
    if (localFile && !localFile.files[0]) {
      status.textContent = `Choose ${fileName} for this local preview.`;
      localFile.focus();
      return;
    }
    const mine = ++generation;
    const passphrase = input.value;
    forget();
    input.disabled = true;
    enter.disabled = true;
    status.setAttribute("aria-busy","true");
    status.textContent = "Opening materials…";
    let message = "Couldn’t load the student materials. Please try again.";
    try {
      let box;
      if (localFile) {
        box = JSON.parse(await localFile.files[0].text());
      } else {
        const response = await fetch(fileName, {cache:"no-store", credentials:"omit", referrerPolicy:"no-referrer"});
        if (response.status === 404) message = "Student materials haven’t been posted yet.";
        if (!response.ok) throw new Error("Unavailable");
        box = await response.json();
      }
      if (mine !== generation) return;
      if (!box || box.v !== 1 || box.module !== moduleId) throw new Error("Unexpected package");
      message = "Couldn’t open the materials. Check your password and try again.";
      const payload = await decrypt(box, passphrase);
      if (mine !== generation) return;
      forget();
      display(payload);
    } catch {
      if (mine !== generation) return;
      clearView();
      status.textContent = message;
      input.setAttribute("aria-invalid", "true");
      input.focus({preventScroll:true});
    } finally {
      if (mine === generation) {
        input.disabled = false;
        enter.disabled = false;
        status.removeAttribute("aria-busy");
      }
    }
  }

  if (!window.isSecureContext || !window.crypto?.subtle) {
    status.textContent = "Open this page over HTTPS in a current browser to access student materials.";
    return;
  }
  if (location.protocol === "file:") {
    // When viewing a rendered file directly, a browser cannot fetch a neighbouring file.
    localFile = element("input");
    localFile.type = "file";
    localFile.id = "local-package";
    localFile.accept = ".json";
    const label = element("label", "", `Local preview · Choose ${fileName}`);
    label.htmlFor = localFile.id;
    controls.prepend(label,localFile);
  }
  controls.hidden = false;
  toggle.addEventListener("click", () => showPassword(input.type === "password"));
  input.addEventListener("input", () => {
    status.textContent = "";
    input.removeAttribute("aria-invalid");
  });
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      unlock();
    }
  });
  enter.addEventListener("click", unlock);
})();

