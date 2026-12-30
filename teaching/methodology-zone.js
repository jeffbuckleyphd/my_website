
/* Shared student view. Only the encrypted module package is fetched.
   The password is read locally, outside a form, and never saved by this script. */
(() => {
  "use strict";
  const page = document.getElementById("jb-module");
  if (!page) return;
  const byId = id => document.getElementById(id);
  if(page.dataset.module !== "methodology") return;
// Format 1 is the original single encrypted package. Format 2 references separate encrypted files.
  const moduleId = "methodology";
  const fileName = moduleId + "-materials.json";
  const subdir = moduleId + "-files";
  const roles = [["brief","Assignment details"],["template","Assignment template"],["criteria","Assessment criteria"]];
  const formats = {
    pdf:"application/pdf", docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", webp:"image/webp"
  };
  const enc = new TextEncoder();
  const utf = value => enc.encode(value);
  const dec = new TextDecoder();
  const two = n => String(n).padStart(2, "0");
  const isImage = item => formats[item.ext]?.startsWith("image/");
  const unpack = b64 => {
    if (typeof b64 !== "string") throw Error("Missing file data");
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  };
  const checkedURL = raw => {
    try {
      const url = new URL(raw);
      if (url.protocol === "https:" && !url.username && !url.password) return url.href;
    } catch {}
    return "";
  };
  const hasContent = t => Boolean(t.note.trim() || t.sketches.length || t.readings.length || t.recordings.some(r => r.url.trim()));
  // Legacy files used content to decide visibility. Snapshot that decision on the first edit.
  const visibleTopic = t => typeof t.visible === "boolean" ? t.visible : hasContent(t);
  const byTopic = (a,b) => b.number - a.number;
  const indexParams = (v, iv) => ({name:"AES-GCM", iv, additionalData:utf(`jb-student-v${v}/${moduleId}`)});
  const fileParams = f => ({name:"AES-GCM", iv:unpack(f.iv), additionalData:utf(`jb-attachment-v2/${moduleId}/${f.id}`)});
  async function indexKey(password, salt) {
    if (salt.length !== 16) throw Error("Invalid salt");
    const start = await crypto.subtle.importKey("raw", utf(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},
      start,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  }
  async function openIndex(box, password) {
    if (box.module !== moduleId || ![1,2].includes(box.v) || unpack(box.iv).length !== 12) throw Error("Incorrect module or file");
    const key = await indexKey(password,unpack(box.salt));
    const clear = await crypto.subtle.decrypt(indexParams(box.v,unpack(box.iv)), key, unpack(box.data));
    const state = JSON.parse(dec.decode(clear));
    if (state.module !== moduleId || !state.files) throw Error("Invalid module data");
    state.note ||= "";
    if (box.v === 1) {
      state.topics = [];
      for (const [id] of roles) {
        const f = state.files[id];
        if (f) f.name = moduleId + "-" + id + "." + f.ext;
      }
    }
    if (!Array.isArray(state.topics)) throw Error("Invalid topic data");
    state.topics.sort(byTopic);
    for (const f of allFiles(state)) {
      if (!Object.hasOwn(formats,f.ext)) throw Error("Unexpected file type");
      if (box.v === 1 ? typeof f.bytes !== "string" : (!/^[a-f0-9]{32}$/.test(f.id) || !f.key || !f.iv)) throw Error("Invalid attachment");
    }
    return {key,state};
  }
  function allFiles(state) {
    return [...roles.map(([id]) => state.files[id]).filter(Boolean), ...state.topics.flatMap(t => [...t.sketches,...t.readings])];
  }
  async function openFile(f, bytes) {
    const key = await crypto.subtle.importKey("raw",unpack(f.key),"AES-GCM",false,["decrypt"]);
    return crypto.subtle.decrypt(fileParams(f),key,bytes);
  }
  function node(tag, cls, text) {
    const e=document.createElement(tag);
    if (cls) e.className=cls;
    if (text !== undefined) e.textContent=text;
    return e;
  }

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
  let filesInput;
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
    filesInput = null;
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
// Download files only on request. The public page never contains a decrypted catalogue.
  async function fileURL(f, version) {
    let bytes;
    if(f.bytes) bytes=unpack(f.bytes);
    else{
      const filename=f.id+".bin";
      let body;
      if(localFile){
        const selected=[...(filesInput?.files||[])].find(x=>x.name===filename);
        if(!selected)throw Error("Choose the attachment folder for the local preview.");
        body=await selected.arrayBuffer();
      }else{
        const reply=await fetch(subdir+"/"+filename,{credentials:"omit",referrerPolicy:"no-referrer"});
        if(!reply.ok)throw Error("Missing file");
        body=await reply.arrayBuffer();
      }
      if(version!==generation)return null;
      bytes=await openFile(f,body);
    }
    if(version!==generation)return null;
    const url=URL.createObjectURL(new Blob([bytes],{type:formats[f.ext]}));
    urls.push(url);
    return url;
  }
  function fileRow(f,title,sub){
    const block=node("div","mt-attachment");
    const button=node("button","mt-resource");
    button.type="button";
    const text=node("span");
    const img=isImage(f);
    text.append(node("strong","",title), node("small","",sub));
    button.append(icon(img?"image":"file-earmark-text"),text,icon(img?"chevron-down":"download"));
    button.setAttribute("aria-label",(img?"View ":"Download ")+title+" ("+f.ext.toUpperCase()+")");
    const message=node("div","mt-feedback");
    message.setAttribute("role","status");
    block.append(button,message);
    const panel=node("div","mt-sketch");
    if(img){
      panel.hidden=true;
      block.append(panel);
      button.setAttribute("aria-expanded","false");
    }
    let cached;
    button.addEventListener("click",async()=>{
      if(button.disabled)return;
      const mine=generation;
      try{
        if(!cached){
          message.textContent="Opening file…";button.disabled=true;
          cached=await fileURL(f,mine);
          if(!cached||mine!==generation)return;
          message.textContent="";
        }
        if(img){
          if(!panel.childElementCount){
            const pic=node("img");
            pic.alt=f.name;
            pic.src=cached;
            pic.onerror=()=>{pic.hidden=true;message.textContent="The image preview is unavailable. Use the download link below.";};
            const save=node("a","md-link");
            save.append(node("span","","Download sketch"),icon("download"));
            save.href=cached;
            save.download=f.name;
            panel.append(pic,save);
          }
          panel.hidden=!panel.hidden;
          button.setAttribute("aria-expanded",String(!panel.hidden));
        }else{
          const a=node("a");a.href=cached;a.download=f.name;
          document.body.append(a);a.click();a.remove();
        }
      }catch{
        message.textContent=localFile?"Choose the methodology-files folder for this preview.":"This file could not be opened. Please try again or contact the lecturer.";
      }finally{button.disabled=false;}
    });
    return block;
  }
  function topicRow(t,expanded){
    const content=hasContent(t);
    const row=node(content?"details":"div","mt-topic");
    if(content)row.open=expanded;
    const summary=node(content?"summary":"div",content?"":"mt-title-only"),copy=node("span","mt-intro");
    const heading=node("span","mt-heading",t.title.trim()||"Topic "+two(t.number));
    const label=node("span","mt-num",two(t.number));
    if(t.title.trim())label.setAttribute("aria-label","Topic "+two(t.number));
    else label.setAttribute("aria-hidden","true");
    copy.append(heading);
    const info=[];
    if(t.date && /^\d{4}-\d{2}-\d{2}$/.test(t.date)){
      const date=new Date(t.date+"T12:00:00");
      if(!isNaN(date))info.push(date.toLocaleDateString("en-IE",{day:"numeric",month:"long",year:"numeric"}));
    }
    if(t.recordings.length)info.push(t.recordings.length+(t.recordings.length===1?" recording":" recordings"));
    if(t.sketches.length)info.push(t.sketches.length+(t.sketches.length===1?" sketch":" sketches"));
    if(t.readings.length)info.push(t.readings.length+(t.readings.length===1?" reading":" readings"));
    if(info.length)copy.append(node("small","",info.join(" · ")));
    summary.append(label,copy);row.append(summary);
    if(!content)return row;
    summary.append(icon("chevron-down"));
    const body=node("div","mt-body");
    if(t.note.trim())body.append(node("p","md-note",t.note));
    if(t.recordings.length){
      const recordings=node("div","mt-recordings");
      t.recordings.forEach((rec,i)=>{
        const href=checkedURL(rec.url);if(!href)return;
        const name=rec.label.trim()||(t.recordings.length>1?"Watch recording "+(i+1):"Watch recording");
        const watch=node("button","mt-recording");
        watch.type="button";
        watch.append(icon("play-circle"),node("span","",name),icon("arrow-up-right"));
        watch.setAttribute("aria-label",name+" (opens in a new tab)");
        watch.addEventListener("click",()=>window.open(href,"_blank","noopener,noreferrer"));
        recordings.append(watch);
      });
      body.append(recordings);
    }
    for(const [key,title] of [["sketches","Class sketches"],["readings","Readings"]]){
      if(!t[key].length)continue;
      body.append(node("h4","mt-label",title));
      for(const f of t[key]){
        body.append(fileRow(f,f.name,(isImage(f)?"View ":"Download ")+f.ext.toUpperCase()));
      }
    }
    row.append(body);
    return row;
  }
  function display(payload){
    const bar=node("div","md-bar"),title=node("h2");
    title.id="zone-title";title.tabIndex=-1;
    title.append(icon("unlock"),document.createTextNode("Student materials"));
    bar.append(title,lockButton(false));
    view.replaceChildren(bar);
    if(localFile&&allFiles(payload).some(f=>f.id)){
      const choice=node("label","mt-local","Local preview · Choose the methodology-files folder to open attachments");
      filesInput=node("input");filesInput.type="file";filesInput.setAttribute("webkitdirectory","");
      choice.append(filesInput);view.append(choice);
    }
    const cols=node("div","mt-cols");
    const hasAssessment=Boolean(payload.note.trim()||roles.some(([id])=>payload.files[id]));
    if(hasAssessment){
      const assess=node("section","mt-assessment");
      assess.append(node("h3","","Assessment"));
      if(payload.note.trim())assess.append(node("p","md-note",payload.note));
      for(const [id,title] of roles){
        const item=payload.files[id];
        if(item)assess.append(fileRow(item,title,item.ext==="docx"?"Word document · DOCX":"PDF"));
      }
      cols.append(assess);
    }
    const topics=payload.topics.filter(visibleTopic).sort(byTopic);
    if(topics.length){
      const list=node("section","mt-topics");
      list.append(node("h3","","Topics"));
      const first=topics.find(hasContent);
      topics.forEach(t=>list.append(topicRow(t,t===first)));
      cols.append(list);
    }
    if(hasAssessment && topics.length)cols.classList.add("mt-both");
    if(!cols.children.length)cols.append(node("p","md-note","No materials have been posted yet."));
    view.append(cols,lockButton(true));
    overview.hidden=true;view.hidden=false;
    intro.textContent="Assessment documents, recordings, class sketches and readings for Research Methodology.";
    document.title="Student materials | "+normalTitle;
    title.focus({preventScroll:true});window.scrollTo({top:0,behavior:"instant"});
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
      if (!box || ![1,2].includes(box.v) || box.module !== moduleId) throw new Error("Unexpected package");
      message = "Couldn’t open the materials. Check your password and try again.";
      const {state:payload} = await openIndex(box, passphrase);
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

