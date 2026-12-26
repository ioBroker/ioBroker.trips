import{createRoot as e,jsx as t,jsxs as n}from"../../../lib/esm/react-19.js";var r=`iob-dialog-close`;function i(e){return!!e.form}var a=[`header`,`staticText`,`divider`];function o(e,t){return e==null?``:typeof e==`object`?e[t]||e.en||Object.values(e).find(e=>!!e)||``:String(e)}function s(e){let t={};for(let[n,r]of Object.entries(e.items||{}))r&&!a.includes(r.type)&&(t[n]=r.type);return t}function c(e){return typeof e==`string`?e:typeof e==`number`||typeof e==`boolean`?e.toString():JSON.stringify(e)}function l(e,t){if(t!=null)switch(e){case`number`:case`slider`:{if(typeof t==`number`)return Number.isFinite(t)?t:void 0;let e=c(t).trim().replace(`,`,`.`);if(!e)return;let n=Number(e);return Number.isFinite(n)?n:void 0}case`checkbox`:return t===!0||t===`true`||t===1||t===`1`;default:return c(t)}}function u(e,t){let n={};for(let[r,i]of Object.entries(e)){let e=l(i,t[r]);e!==void 0&&(n[r]=e)}return n}var d=`"Roboto", "Helvetica", "Arial", sans-serif`,f=Object.freeze({type:`light`,primary:`#3399CC`,primaryContrast:`#FFFFFF`,secondary:`#164477`,secondaryContrast:`#FFFFFF`,background:`#FFFFFF`,paper:`#FFFFFF`,text:`rgba(0, 0, 0, 0.87)`,textSecondary:`rgba(0, 0, 0, 0.6)`,divider:`rgba(0, 0, 0, 0.12)`,error:`#D32F2F`,warning:`#ED6C02`,info:`#0288D1`,success:`#2E7D32`,fontFamily:d,fontSize:14,borderRadius:4}),p=Object.freeze({type:`dark`,primary:`#4DABF5`,primaryContrast:`rgba(0, 0, 0, 0.87)`,secondary:`#436A93`,secondaryContrast:`#FFFFFF`,background:`#121212`,paper:`#121212`,text:`#FFFFFF`,textSecondary:`rgba(255, 255, 255, 0.7)`,divider:`rgba(255, 255, 255, 0.12)`,error:`#F44336`,warning:`#FFA726`,info:`#29B6F6`,success:`#66BB6A`,fontFamily:d,fontSize:14,borderRadius:4}),m=[`primary`,`primaryContrast`,`secondary`,`secondaryContrast`,`background`,`paper`,`text`,`textSecondary`,`divider`,`error`,`warning`,`info`,`success`,`fontFamily`],h=[`fontSize`,`borderRadius`];function g(e){return{...e===`dark`?p:f}}function _(e){if(!e||typeof e!=`object`)return g(typeof e==`string`?e:`light`);let t=e,n=g(typeof t.type==`string`?t.type:`light`);for(let e of m){let r=t[e];typeof r==`string`&&r.trim()&&(n[e]=r.trim())}for(let e of h){let r=t[e],i=typeof r==`string`?parseFloat(r):r;typeof i==`number`&&Number.isFinite(i)&&i>=0&&(n[e]=i)}return n}function v(e,t){return e.type===t.type&&m.every(n=>e[n]===t[n])&&h.every(n=>e[n]===t[n])}function y(e){return`--iob-${e.replace(/[A-Z]/g,e=>`-${e.toLowerCase()}`)}`}function b(e){let t={};for(let n of m)t[y(n)]=e[n];for(let n of h)t[y(n)]=`${e[n]}px`;return t[`color-scheme`]=e.type,t}var x={ok:{en:`OK`,"zh-cn":`确定`},cancel:{en:`Cancel`,de:`Abbrechen`,ru:`Отмена`,pt:`Cancelar`,nl:`Annuleren`,fr:`Annuler`,it:`Annulla`,es:`Cancelar`,pl:`Anuluj`,uk:`Скасувати`,"zh-cn":`取消`},close:{en:`Close`,de:`Schließen`,ru:`Закрыть`,pt:`Fechar`,nl:`Sluiten`,fr:`Fermer`,it:`Chiudi`,es:`Cerrar`,pl:`Zamknij`,uk:`Закрити`,"zh-cn":`关闭`}},ee=`
dialog {
    box-sizing: border-box;
    width: 480px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    padding: 0;
    border: 0;
    border-radius: calc(var(--iob-border-radius) * 2);
    background: var(--iob-paper);
    color: var(--iob-text);
    font-family: var(--iob-font-family);
    font-size: var(--iob-font-size);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
}
/* as the dialogs of MUI: a dark paper gets lighter the higher it lies */
dialog.dark { background-image: linear-gradient(rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.16)); }
dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
dialog:focus { outline: none; }
form { display: flex; flex-direction: column; height: 100%; max-height: inherit; margin: 0; }
header { display: flex; align-items: center; gap: 8px; padding: 12px 8px 12px 16px; font-size: 1.15em; font-weight: 500; }
header span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.body { flex: 1; min-height: 0; padding: 0 16px 16px; overflow: auto; display: flex; flex-direction: column; gap: 12px; }
footer { display: flex; justify-content: flex-end; gap: 8px; padding: 0 16px 16px; }
button { font: inherit; padding: 6px 16px; border-radius: var(--iob-border-radius); border: 1px solid var(--iob-primary); background: transparent; color: var(--iob-primary); cursor: pointer; }
button.primary { background: var(--iob-primary); color: var(--iob-primary-contrast); }
button.close { border: 0; padding: 2px 8px; font-size: 1.4em; line-height: 1; color: var(--iob-text-secondary); }
label { display: flex; flex-direction: column; gap: 4px; }
label.check { flex-direction: row; align-items: center; gap: 8px; }
input, select, textarea { font: inherit; accent-color: var(--iob-primary); }
.help { color: var(--iob-text-secondary); font-size: 0.85em; }
h3 { margin: 4px 0 0; font-size: 1em; }
p { margin: 0; }
hr { width: 100%; border: 0; border-top: 1px solid var(--iob-divider); margin: 0; }
[hidden] { display: none !important; }
`;function S(e){if(!e)return null;try{let t=Function(`data`,`return (${e});`);return e=>{try{return!!t(e)}catch{return!1}}}catch{return null}}function C(e){return typeof e==`string`?e:typeof e==`number`||typeof e==`boolean`?String(e):``}function w(e){let{input:t,setting:n}=e;if(t)return t instanceof HTMLInputElement&&t.type===`checkbox`?t.checked:t instanceof HTMLSelectElement?n.options?.[t.selectedIndex]?.value:t.value}function te(e,t,n,r,i){let a={name:t,setting:n,box:e.createElement(`div`),hidden:S(n.hidden),disabled:S(n.disabled)},s=o(n.label,i);switch(n.type){case`header`:return a.box=e.createElement(`h3`),a.box.textContent=o(n.text,i)||s,a;case`staticText`:return a.box=e.createElement(`p`),a.box.textContent=o(n.text,i)||s,a;case`divider`:return a.box=e.createElement(`hr`),a}let c=e.createElement(`label`);a.box=c;let l=e.createElement(`span`);if(l.textContent=s||t,n.type===`checkbox`){let t=e.createElement(`input`);t.type=`checkbox`,t.checked=r===!0||r===`true`,c.className=`check`,c.append(t,l),a.input=t}else if(n.type===`select`){let t=e.createElement(`select`);for(let r of n.options||[]){let n=e.createElement(`option`);n.textContent=o(r.label,i),t.append(n)}let s=(n.options||[]).findIndex(e=>String(e.value)===C(r));t.selectedIndex=s===-1?0:s,c.append(l,t),a.input=t}else if(n.type===`text`&&(n.minRows||1)>1){let t=e.createElement(`textarea`);t.rows=n.minRows||2,t.value=C(r),c.append(l,t),a.input=t}else{let t=e.createElement(`input`),i=C(r);switch(n.type){case`number`:case`slider`:t.type=n.type===`slider`?`range`:`number`,n.min!==void 0&&(t.min=String(n.min)),n.max!==void 0&&(t.max=String(n.max)),t.step=n.step===void 0?`any`:String(n.step);break;case`password`:t.type=`password`;break;case`color`:t.type=!i||/^#[0-9a-f]{6}$/i.test(i)?`color`:`text`;break;default:t.type=`text`}if(t.value=i,t.type===`range`){let n=e.createElement(`output`);n.textContent=t.value,t.addEventListener(`input`,()=>n.textContent=t.value),l.append(`: `,n)}c.append(l,t),a.input=t}if(n.help){let t=e.createElement(`span`);t.className=`help`,t.textContent=o(n.help,i),c.append(t)}return a}function ne(e,t={}){let n=t.lang||`en`,a=document,c=e=>x[e][n]||x[e].en||e,l=a.createElement(`div`);l.setAttribute(`data-iob-dialog`,``);let d=l.attachShadow({mode:`open`}),f=a.createElement(`style`);f.textContent=ee;let p=a.createElement(`dialog`),m=_(t.theme);p.className=m.type===`dark`?`dark`:``;for(let[e,t]of Object.entries(b(m)))p.style.setProperty(e,t);e.width&&(p.style.width=`${e.width}px`),e.height&&(p.style.height=`${e.height}px`);let h=a.createElement(`form`),g=a.createElement(`header`),v=a.createElement(`span`);v.textContent=o(e.title,n);let y=a.createElement(`button`);y.type=`button`,y.className=`close`,y.title=c(`close`),y.setAttribute(`aria-label`,c(`close`)),y.textContent=`×`,g.append(v,y);let S=a.createElement(`div`);return S.className=`body`,h.append(g,S),p.append(h),d.append(f,p),new Promise(t=>{let f=!1,m=e=>{f||(f=!0,p.open&&p.close(),l.remove(),t(e))};if(y.addEventListener(`click`,()=>m(null)),p.addEventListener(`close`,()=>m(null)),h.addEventListener(`submit`,e=>e.preventDefault()),i(e)){let t={},r=[];for(let[t,i]of Object.entries(e.form.items||{})){let o=e.data?.[t]??i.default,s=te(a,t,i,o,n);r.push(s),S.append(s.box)}let i=()=>{for(let e of r)e.input&&(t[e.name]=w(e));return t},l=()=>{let e=i();for(let t of r)t.box.hidden=t.hidden?t.hidden(e):!1,t.input&&(t.input.disabled=t.disabled?t.disabled(e):!1)};h.addEventListener(`input`,l),h.addEventListener(`change`,l),l();let d=r.find(e=>e.input&&!e.box.hidden&&!e.input.disabled);d?.input&&(d.input.autofocus=!0);let f=a.createElement(`footer`),p=a.createElement(`button`);p.type=`button`,p.textContent=o(e.cancel,n)||c(`cancel`),p.addEventListener(`click`,()=>m(null));let g=a.createElement(`button`);g.type=`submit`,g.className=`primary`,g.textContent=o(e.ok,n)||c(`ok`),f.append(p,g),h.append(f),h.addEventListener(`submit`,()=>m(u(s(e.form),i())))}else S.append(e.element),p.addEventListener(r,e=>m(e.detail??null));a.body.append(l),p.showModal(),d.activeElement&&d.activeElement!==y||(p.tabIndex=-1,p.focus())})}function T(e){return[...new Set(e.filter(e=>typeof e==`string`&&!!e))]}var re=[`socket`,`dialogs`,`theme`,`editMode`,`settings`,`value`],ie=class extends HTMLElement{states={};objects={};#e=null;#t={};#n=_(`light`);#r=!1;#i=null;#a=void 0;#o=null;#s=!1;#c=(e,t)=>{this.#o?.states.includes(e)&&(this.states[e]=t||null,this.#_())};#l=(e,t)=>{this.#o?.objects.includes(e)&&(this.objects[e]=t||null,this.#d())};get socket(){return this.#e}set socket(e){this.#e=e||null,this.#d()}get settings(){return this.#t}set settings(e){this.#t=e||{},this.#d()}get theme(){return this.#n}set theme(e){let t=_(e);v(t,this.#n)||(this.#n=t,this.#u(),this.#_())}get editMode(){return this.#r}set editMode(e){let t=!!e;t!==this.#r&&(this.#r=t,this.#_())}get dialogs(){return this.#i}set dialogs(e){this.#i=e||null}get value(){return this.#a}set value(e){e!==this.#a&&(this.#a=e,this.#_())}connectedCallback(){for(let e of re)if(Object.prototype.hasOwnProperty.call(this,e)){let t=this[e];delete this[e],this[e]=t}this.#u(),this.#d()}disconnectedCallback(){this.#g()}getStateIds(e){return[]}getObjectIds(e){return[]}get systemLang(){return this.#e?.systemLang||`en`}text(e){return o(e,this.systemLang)}setState(e,t){return this.#e&&!this.#r?this.#e.setState(e,t):Promise.resolve()}changeValue(e){return this.#r||this.emit(`iob-change`,e)?!1:(this.value=e,!0)}emit(e,t){return this.dispatchEvent(new CustomEvent(e,{detail:t,bubbles:!0,composed:!0,cancelable:!0}))}async openDialog(e){if(this.#r)return null;let t=this.#i?await this.#i.open(e):await ne(e,{lang:this.systemLang,theme:this.#n});return i(e)?t&&typeof t==`object`?u(s(e.form),t):null:t??null}#u(){for(let[e,t]of Object.entries(b(this.#n)))this.style.setProperty(e,t)}#d(){if(!this.isConnected)return;let e=this.#e,t=e?T(this.getStateIds(this.#t)):[],n=e?T(this.getObjectIds(this.#t)):[];this.#o&&this.#o.socket!==e&&this.#g();let r=this.#o?.states||[],i=this.#o?.objects||[],a=r.filter(e=>!t.includes(e)),o=i.filter(e=>!n.includes(e)),s=t.filter(e=>!r.includes(e)),c=n.filter(e=>!i.includes(e));e&&a.length&&e.unsubscribeState(a,this.#c),e&&o.length&&this.#h(e,o);for(let e of a)delete this.states[e];for(let e of[...a,...o])!t.includes(e)&&!n.includes(e)&&delete this.objects[e];this.#o=e&&(t.length||n.length)?{socket:e,states:t,objects:n}:null,e&&s.length&&this.#p(e,s),e&&c.length&&this.#m(e,c),this.#_()}#f(e,t,n){return this.#o?.socket===e&&this.#o[t].includes(n)}#p(e,t){e.subscribeState(t,this.#c).catch(e=>console.warn(`<${this.localName}>: cannot subscribe ${t.join(`, `)}: ${e}`));for(let n of t)e.getState(n).then(t=>{this.#f(e,`states`,n)&&this.states[n]===void 0&&(this.states[n]=t||null,this.#_())}).catch(()=>{}),e.getObject(n).then(t=>{this.#f(e,`states`,n)&&!this.#f(e,`objects`,n)&&(this.objects[n]=t||null,this.#_())}).catch(()=>{})}#m(e,t){e.subscribeObject(t,this.#l).catch(e=>console.warn(`<${this.localName}>: cannot subscribe the objects ${t.join(`, `)}: ${e}`));for(let n of t)e.getObject(n).then(t=>{this.#f(e,`objects`,n)&&(this.objects[n]=t||null,this.#d())}).catch(()=>{})}#h(e,t){e.unsubscribeObject(t,this.#l).catch(()=>{})}#g(){if(this.#o){let{socket:e,states:t,objects:n}=this.#o;t.length&&e.unsubscribeState(t,this.#c),n.length&&this.#h(e,n),this.#o=null}this.states={},this.objects={}}#_(){this.#s||(this.#s=!0,queueMicrotask(()=>{this.#s=!1,this.isConnected&&this.render()}))}};function ae(e,t){let n=typeof e==`string`?e:e.tag;customElements.get(n)||customElements.define(n,t)}var E=`iob-trips-journal`,D=`.leaflet-pane,.leaflet-tile,.leaflet-marker-icon,.leaflet-marker-shadow,.leaflet-tile-container,.leaflet-pane>svg,.leaflet-pane>canvas,.leaflet-zoom-box,.leaflet-image-layer,.leaflet-layer{position:absolute;top:0;left:0}.leaflet-container{overflow:hidden}.leaflet-tile,.leaflet-marker-icon,.leaflet-marker-shadow{-webkit-user-select:none;user-select:none;-webkit-user-drag:none}.leaflet-tile::selection{background:0 0}.leaflet-safari .leaflet-tile{image-rendering:-webkit-optimize-contrast}.leaflet-safari .leaflet-tile-container{-webkit-transform-origin:0 0;width:1600px;height:1600px}.leaflet-marker-icon,.leaflet-marker-shadow{display:block}.leaflet-container .leaflet-overlay-pane svg{max-width:none!important;max-height:none!important}.leaflet-container .leaflet-marker-pane img,.leaflet-container .leaflet-shadow-pane img,.leaflet-container .leaflet-tile-pane img,.leaflet-container img.leaflet-image-layer,.leaflet-container .leaflet-tile{width:auto;padding:0;max-width:none!important;max-height:none!important}.leaflet-container img.leaflet-tile{mix-blend-mode:plus-lighter}.leaflet-container.leaflet-touch-zoom{-ms-touch-action:pan-x pan-y;touch-action:pan-x pan-y}.leaflet-container.leaflet-touch-drag{-ms-touch-action:pinch-zoom;touch-action:none;touch-action:pinch-zoom}.leaflet-container.leaflet-touch-drag.leaflet-touch-zoom{-ms-touch-action:none;touch-action:none}.leaflet-container{-webkit-tap-highlight-color:transparent}.leaflet-container a{-webkit-tap-highlight-color:#33b5e566}.leaflet-tile{filter:inherit;visibility:hidden}.leaflet-tile-loaded{visibility:inherit}.leaflet-zoom-box{box-sizing:border-box;z-index:800;width:0;height:0}.leaflet-overlay-pane svg{-moz-user-select:none}.leaflet-pane{z-index:400}.leaflet-tile-pane{z-index:200}.leaflet-overlay-pane{z-index:400}.leaflet-shadow-pane{z-index:500}.leaflet-marker-pane{z-index:600}.leaflet-tooltip-pane{z-index:650}.leaflet-popup-pane{z-index:700}.leaflet-map-pane canvas{z-index:100}.leaflet-map-pane svg{z-index:200}.leaflet-vml-shape{width:1px;height:1px}.lvml{display:inline-block;position:absolute}.leaflet-control{z-index:800;pointer-events:visiblePainted;pointer-events:auto;position:relative}.leaflet-top,.leaflet-bottom{z-index:1000;pointer-events:none;position:absolute}.leaflet-top{top:0}.leaflet-right{right:0}.leaflet-bottom{bottom:0}.leaflet-left{left:0}.leaflet-control{float:left;clear:both}.leaflet-right .leaflet-control{float:right}.leaflet-top .leaflet-control{margin-top:10px}.leaflet-bottom .leaflet-control{margin-bottom:10px}.leaflet-left .leaflet-control{margin-left:10px}.leaflet-right .leaflet-control{margin-right:10px}.leaflet-fade-anim .leaflet-popup{opacity:0;transition:opacity .2s linear}.leaflet-fade-anim .leaflet-map-pane .leaflet-popup{opacity:1}.leaflet-zoom-animated{transform-origin:0 0}svg.leaflet-zoom-animated{will-change:transform}.leaflet-zoom-anim .leaflet-zoom-animated{-webkit-transition:-webkit-transform .25s cubic-bezier(0,0,.25,1);-moz-transition:-moz-transform .25s cubic-bezier(0,0,.25,1);transition:transform .25s cubic-bezier(0,0,.25,1)}.leaflet-zoom-anim .leaflet-tile,.leaflet-pan-anim .leaflet-tile{transition:none}.leaflet-zoom-anim .leaflet-zoom-hide{visibility:hidden}.leaflet-interactive{cursor:pointer}.leaflet-grab{cursor:-webkit-grab;cursor:-moz-grab;cursor:grab}.leaflet-crosshair,.leaflet-crosshair .leaflet-interactive{cursor:crosshair}.leaflet-popup-pane,.leaflet-control{cursor:auto}.leaflet-dragging .leaflet-grab,.leaflet-dragging .leaflet-grab .leaflet-interactive,.leaflet-dragging .leaflet-marker-draggable{cursor:move;cursor:-webkit-grabbing;cursor:-moz-grabbing;cursor:grabbing}.leaflet-marker-icon,.leaflet-marker-shadow,.leaflet-image-layer,.leaflet-pane>svg path,.leaflet-tile-container{pointer-events:none}.leaflet-marker-icon.leaflet-interactive,.leaflet-image-layer.leaflet-interactive,.leaflet-pane>svg path.leaflet-interactive,svg.leaflet-image-layer.leaflet-interactive path{pointer-events:visiblePainted;pointer-events:auto}.leaflet-container{outline-offset:1px;background:#ddd}.leaflet-container a{color:#0078a8}.leaflet-zoom-box{background:#ffffff80;border:2px dotted #38f}.leaflet-container{font-family:Helvetica Neue,Arial,Helvetica,sans-serif;font-size:.75rem;line-height:1.5}.leaflet-bar{border-radius:4px;box-shadow:0 1px 5px #000000a6}.leaflet-bar a{text-align:center;color:#000;background-color:#fff;border-bottom:1px solid #ccc;width:26px;height:26px;line-height:26px;text-decoration:none;display:block}.leaflet-bar a,.leaflet-control-layers-toggle{background-position:50%;background-repeat:no-repeat;display:block}.leaflet-bar a:hover,.leaflet-bar a:focus{background-color:#f4f4f4}.leaflet-bar a:first-child{border-top-left-radius:4px;border-top-right-radius:4px}.leaflet-bar a:last-child{border-bottom:none;border-bottom-right-radius:4px;border-bottom-left-radius:4px}.leaflet-bar a.leaflet-disabled{cursor:default;color:#bbb;background-color:#f4f4f4}.leaflet-touch .leaflet-bar a{width:30px;height:30px;line-height:30px}.leaflet-touch .leaflet-bar a:first-child{border-top-left-radius:2px;border-top-right-radius:2px}.leaflet-touch .leaflet-bar a:last-child{border-bottom-right-radius:2px;border-bottom-left-radius:2px}.leaflet-control-zoom-in,.leaflet-control-zoom-out{text-indent:1px;font:700 18px Lucida Console,Monaco,monospace}.leaflet-touch .leaflet-control-zoom-in,.leaflet-touch .leaflet-control-zoom-out{font-size:22px}.leaflet-control-layers{background:#fff;border-radius:5px;box-shadow:0 1px 5px #0006}.leaflet-control-layers-toggle{width:36px;height:36px}.leaflet-retina .leaflet-control-layers-toggle{background-size:26px 26px}.leaflet-touch .leaflet-control-layers-toggle{width:44px;height:44px}.leaflet-control-layers .leaflet-control-layers-list,.leaflet-control-layers-expanded .leaflet-control-layers-toggle{display:none}.leaflet-control-layers-expanded .leaflet-control-layers-list{display:block;position:relative}.leaflet-control-layers-expanded{color:#333;background:#fff;padding:6px 10px 6px 6px}.leaflet-control-layers-scrollbar{padding-right:5px;overflow:hidden scroll}.leaflet-control-layers-selector{margin-top:2px;position:relative;top:1px}.leaflet-control-layers label{font-size:1.08333em;display:block}.leaflet-control-layers-separator{border-top:1px solid #ddd;height:0;margin:5px -10px 5px -6px}.leaflet-container .leaflet-control-attribution{background:#fffc;margin:0}.leaflet-control-attribution,.leaflet-control-scale-line{color:#333;padding:0 5px;line-height:1.4}.leaflet-control-attribution a{text-decoration:none}.leaflet-control-attribution a:hover,.leaflet-control-attribution a:focus{text-decoration:underline}.leaflet-attribution-flag{width:1em;height:.6669em;vertical-align:baseline!important;display:inline!important}.leaflet-left .leaflet-control-scale{margin-left:5px}.leaflet-bottom .leaflet-control-scale{margin-bottom:5px}.leaflet-control-scale-line{white-space:nowrap;box-sizing:border-box;text-shadow:1px 1px #fff;background:#fffc;border:2px solid #777;border-top:none;padding:2px 5px 1px;line-height:1.1}.leaflet-control-scale-line:not(:first-child){border-top:2px solid #777;border-bottom:none;margin-top:-2px}.leaflet-control-scale-line:not(:first-child):not(:last-child){border-bottom:2px solid #777}.leaflet-touch .leaflet-control-attribution,.leaflet-touch .leaflet-control-layers,.leaflet-touch .leaflet-bar{box-shadow:none}.leaflet-touch .leaflet-control-layers,.leaflet-touch .leaflet-bar{background-clip:padding-box;border:2px solid #0003}.leaflet-popup{text-align:center;margin-bottom:20px;position:absolute}.leaflet-popup-content-wrapper{text-align:left;border-radius:12px;padding:1px}.leaflet-popup-content{min-height:1px;margin:13px 24px 13px 20px;font-size:1.08333em;line-height:1.3}.leaflet-popup-content p{margin:1.3em 0}.leaflet-popup-tip-container{pointer-events:none;width:40px;height:20px;margin-top:-1px;margin-left:-20px;position:absolute;left:50%;overflow:hidden}.leaflet-popup-tip{pointer-events:auto;width:17px;height:17px;margin:-10px auto 0;padding:1px;transform:rotate(45deg)}.leaflet-popup-content-wrapper,.leaflet-popup-tip{color:#333;background:#fff;box-shadow:0 3px 14px #0006}.leaflet-container a.leaflet-popup-close-button{text-align:center;color:#757575;background:0 0;border:none;width:24px;height:24px;font:16px/24px Tahoma,Verdana,sans-serif;text-decoration:none;position:absolute;top:0;right:0}.leaflet-container a.leaflet-popup-close-button:hover,.leaflet-container a.leaflet-popup-close-button:focus{color:#585858}.leaflet-popup-scrolled{overflow:auto}.leaflet-oldie .leaflet-popup-content-wrapper{-ms-zoom:1}.leaflet-oldie .leaflet-popup-tip{-ms-filter:"progid:DXImageTransform.Microsoft.Matrix(M11=0.70710678, M12=0.70710678, M21=-0.70710678, M22=0.70710678)";width:24px;filter:progid:DXImageTransform.Microsoft.Matrix(M11=.707107, M12=.707107, M21=-.707107, M22=.707107);margin:0 auto}.leaflet-oldie .leaflet-control-zoom,.leaflet-oldie .leaflet-control-layers,.leaflet-oldie .leaflet-popup-content-wrapper,.leaflet-oldie .leaflet-popup-tip{border:1px solid #999}.leaflet-div-icon{background:#fff;border:1px solid #666}.leaflet-tooltip{color:#222;white-space:nowrap;-webkit-user-select:none;user-select:none;pointer-events:none;background-color:#fff;border:1px solid #fff;border-radius:3px;padding:6px;position:absolute;box-shadow:0 1px 3px #0006}.leaflet-tooltip.leaflet-interactive{cursor:pointer;pointer-events:auto}.leaflet-tooltip-top:before,.leaflet-tooltip-bottom:before,.leaflet-tooltip-left:before,.leaflet-tooltip-right:before{pointer-events:none;content:"";background:0 0;border:6px solid #0000;position:absolute}.leaflet-tooltip-bottom{margin-top:6px}.leaflet-tooltip-top{margin-top:-6px}.leaflet-tooltip-bottom:before,.leaflet-tooltip-top:before{margin-left:-6px;left:50%}.leaflet-tooltip-top:before{border-top-color:#fff;margin-bottom:-12px;bottom:0}.leaflet-tooltip-bottom:before{border-bottom-color:#fff;margin-top:-12px;margin-left:-6px;top:0}.leaflet-tooltip-left{margin-left:-6px}.leaflet-tooltip-right{margin-left:6px}.leaflet-tooltip-left:before,.leaflet-tooltip-right:before{margin-top:-6px;top:50%}.leaflet-tooltip-left:before{border-left-color:#fff;margin-right:-12px;right:0}.leaflet-tooltip-right:before{border-right-color:#fff;margin-left:-12px;left:0}@media print{.leaflet-control{-webkit-print-color-adjust:exact;-moz-print-color-adjust:exact;print-color-adjust:exact}}`,O=`
* {
    box-sizing: border-box;
}
.root, .dialog {
    --tint: color-mix(in srgb, currentColor 6%, transparent);
    --hover: color-mix(in srgb, currentColor 10%, transparent);
    --frame: color-mix(in srgb, currentColor 16%, transparent);
    --muted: color-mix(in srgb, currentColor 66%, transparent);
    --faint: color-mix(in srgb, currentColor 45%, transparent);
    -webkit-tap-highlight-color: transparent;
}
.ellipsis {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
.edit {
    pointer-events: none;
}
.hint {
    width: 100%;
    height: 100%;
    padding: 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    text-align: center;
    color: var(--muted, inherit);
    opacity: 0.8;
    font-size: clamp(11px, 5cqmin, 15px);
}
.hint svg {
    width: clamp(18px, 12cqmin, 36px);
    height: clamp(18px, 12cqmin, 36px);
    fill: currentColor;
}
`,k=`
:host {
    display: block;
    width: 100%;
    height: 100%;
}
.mount {
    width: 100%;
    height: 100%;
    /* the size of the box does not depend on what is in it - no loop between measuring and laying out */
    container-type: size;
}
.root {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
}
`,oe=`
:host {
    display: block;
}
.dialog {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    min-width: min(640px, 80vw);
    color: inherit;
    font: inherit;
}
.dialog-map {
    position: relative;
    height: min(70vh, 560px);
    border-radius: calc(var(--iob-border-radius, 4px) * 2);
    overflow: hidden;
}
.dialog .hint {
    height: min(40vh, 240px);
}
`,A=`
.trip-panel {
    position: relative;
    width: 100%;
    height: 100%;
    container-type: size;
}
.map-view,
.leaflet-host {
    position: absolute;
    inset: 0;
}
.leaflet-host.leaflet-container {
    background: color-mix(in srgb, currentColor 8%, transparent);
    font-family: inherit;
    color: var(--iob-text);
}
/*
 * the tiles of a light map, dimmed for a dark theme: the colors stay the ones of the map (water blue, forest green),
 * inverting them would turn roads black and land into strange colors
 */
.map-view.dark .leaflet-tile-pane {
    filter: brightness(0.62) contrast(1.08) saturate(0.85);
}
.leaflet-bar,
.leaflet-touch .leaflet-bar {
    border-color: color-mix(in srgb, var(--iob-text) 22%, transparent);
}
.leaflet-bar a,
.leaflet-bar a:hover,
.leaflet-bar a:focus {
    background-color: var(--iob-paper);
    color: var(--iob-text);
    border-bottom-color: var(--iob-divider);
}
.leaflet-bar a:hover {
    background-color: color-mix(in srgb, var(--iob-paper) 86%, var(--iob-text));
}
.leaflet-bar a.leaflet-disabled {
    background-color: var(--iob-paper);
    color: var(--iob-text-secondary);
    opacity: 0.5;
}
.trip-fit {
    display: flex !important;
    align-items: center;
    justify-content: center;
}
.trip-fit svg {
    width: 18px;
    height: 18px;
    fill: currentColor;
}
.leaflet-container .leaflet-control-attribution {
    background: color-mix(in srgb, var(--iob-paper) 78%, transparent);
    color: var(--iob-text-secondary);
}
.leaflet-container .leaflet-control-attribution a {
    color: var(--iob-primary);
}
.leaflet-tooltip {
    background: var(--iob-paper);
    color: var(--iob-text);
    border-color: var(--iob-divider);
    font: inherit;
    font-size: 12px;
    line-height: 1.4;
}
.leaflet-tooltip-top::before {
    border-top-color: var(--iob-paper);
}
.leaflet-tooltip-bottom::before {
    border-bottom-color: var(--iob-paper);
}
.leaflet-tooltip-left::before {
    border-left-color: var(--iob-paper);
}
.leaflet-tooltip-right::before {
    border-right-color: var(--iob-paper);
}
.trip-tip div:first-child {
    font-weight: 600;
}
/* the paths take their colors from the theme: CSS wins over the attributes Leaflet sets */
.trip-casing {
    stroke: var(--iob-paper);
    stroke-opacity: 0.85;
}
.trip-track {
    stroke: var(--iob-primary);
    stroke-opacity: 0.95;
}
.trip-marker {
    stroke: var(--iob-paper);
    stroke-opacity: 1;
}
.trip-start {
    fill: var(--iob-success);
}
.trip-end {
    fill: var(--iob-error);
}
.trip-stop {
    fill: var(--iob-warning);
}
.trip-position .dot,
.trip-position .pulse {
    position: absolute;
    border-radius: 50%;
}
.trip-position .pulse {
    inset: 0;
    background: color-mix(in srgb, var(--iob-primary) 30%, transparent);
}
.trip-position .dot {
    inset: 4px;
    background: color-mix(in srgb, var(--iob-primary) 55%, var(--iob-text-secondary));
    border: 3px solid var(--iob-paper);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
}
.trip-position.running .dot {
    background: var(--iob-primary);
}
.trip-position.running .pulse {
    animation: trip-pulse 1.8s ease-out infinite;
}
@keyframes trip-pulse {
    from {
        transform: scale(0.6);
        opacity: 1;
    }
    to {
        transform: scale(2.2);
        opacity: 0;
    }
}
.info {
    position: absolute;
    top: 10px;
    right: 10px;
    z-index: 1000;
    max-width: calc(100% - 64px);
    padding: 6px 10px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-radius: calc(var(--iob-border-radius, 4px) * 2);
    background: color-mix(in srgb, var(--iob-paper) 90%, transparent);
    color: var(--iob-text);
    box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3);
    font-size: 12px;
    line-height: 1.35;
}
.info-status {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--iob-text-secondary);
}
.live-dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--iob-success);
    animation: trip-blink 1.6s ease-in-out infinite;
}
@keyframes trip-blink {
    50% {
        opacity: 0.3;
    }
}
.info-route {
    font-weight: 600;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
.info-values {
    display: flex;
    flex-wrap: wrap;
    column-gap: 14px;
    row-gap: 2px;
    margin-top: 2px;
}
.info-value {
    display: flex;
    flex-direction: column;
    min-width: 0;
}
.info-number {
    font-size: 15px;
    font-weight: 700;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.info-label {
    font-size: 10px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
    color: var(--iob-text-secondary);
}
.info-note {
    max-width: 260px;
    font-size: 11px;
    color: var(--iob-warning);
}
@container (max-width: 320px) {
    .info-label {
        display: none;
    }
    .info-values {
        column-gap: 10px;
    }
    .info-number {
        font-size: 13px;
    }
}
@container (max-height: 200px) {
    .info-route,
    .info-note {
        display: none;
    }
}
@container (max-height: 130px) or (max-width: 220px) {
    .info,
    .leaflet-control-zoom,
    .trip-fit {
        display: none !important;
    }
}
@media (prefers-reduced-motion: reduce) {
    .trip-position.running .pulse,
    .live-dot {
        animation: none;
    }
}
`;`${O}${k}${D}${A}`,`${O}${oe}${D}${A}`,`${O}${k}${D}${A}`,`${O}${k}${D}${A}`;var j=`${O}${k}
.journal {
    display: flex;
    flex-direction: column;
}
.journal-bar {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--frame);
}
.object-select {
    min-width: 120px;
    max-width: 100%;
    padding: 4px 8px;
    border: 1px solid var(--frame);
    border-radius: var(--iob-border-radius, 4px);
    background: var(--iob-paper, transparent);
    color: inherit;
    font: inherit;
}
.year-select {
    min-width: 80px;
}
.object-select:focus-visible,
.bar-button:focus-visible,
.journal textarea:focus-visible,
.comment-text:focus-visible,
.comment-add:focus-visible {
    outline: 2px solid var(--iob-primary);
    outline-offset: 1px;
}
.bar-space {
    flex: 1 1 auto;
}
.bar-error {
    max-width: 50%;
    font-size: 12px;
    color: var(--iob-error);
}
.bar-button {
    padding: 4px 12px;
    border: 1px solid var(--frame);
    border-radius: var(--iob-border-radius, 4px);
    background: transparent;
    color: var(--iob-primary);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
}
.bar-button.primary {
    border-color: var(--iob-primary);
    background: var(--iob-primary);
    color: var(--iob-primary-contrast, #fff);
}
.bar-button:hover:not(:disabled) {
    filter: brightness(1.1);
    background: color-mix(in srgb, var(--iob-primary) 10%, transparent);
}
.bar-button.primary:hover:not(:disabled) {
    background: var(--iob-primary);
}
.bar-button:disabled {
    opacity: 0.5;
    cursor: default;
}
.draft {
    flex: none;
    padding: 8px;
    border-bottom: 1px solid var(--frame);
    background: var(--tint);
}
.journal textarea {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 6px 8px;
    border: 1px solid var(--frame);
    border-radius: var(--iob-border-radius, 4px);
    background: var(--iob-paper, transparent);
    color: inherit;
    font: inherit;
    resize: vertical;
}
.draft-buttons {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
}
.journal-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
}
.day-header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--muted);
    background: color-mix(in srgb, var(--iob-paper, Canvas) 92%, currentColor);
    border-bottom: 1px solid var(--frame);
}
.day-sum {
    font-variant-numeric: tabular-nums;
}
.entry {
    --kind: var(--muted);
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    gap: 10px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--frame);
}
.entry.event-start,
.entry.event-end {
    --kind: var(--iob-primary);
}
.entry.event-anchor,
.entry.event-anchorUp {
    --kind: var(--iob-success);
}
.entry.event-engineOn,
.entry.event-engineOff {
    --kind: var(--iob-warning);
}
.entry-time {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
}
.entry-clock {
    font-size: 15px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.entry-sign {
    font-size: 16px;
    line-height: 1;
    color: var(--kind);
}
.entry-main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
}
.entry-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
}
.entry-event {
    flex: none;
    font-weight: 600;
    color: var(--kind);
}
.entry-place {
    font-weight: 500;
}
.entry-position {
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: pre;
}
.entry-facts {
    font-size: 13px;
    font-variant-numeric: tabular-nums;
}
.entry-values {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
    margin-top: 2px;
}
.value {
    display: inline-flex;
    gap: 5px;
    padding: 1px 8px;
    border-radius: 10px;
    background: var(--tint);
    font-size: 12px;
    white-space: nowrap;
}
.value-name {
    color: var(--muted);
}
.value-value {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.entry-comment {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-top: 2px;
}
.comment-text,
.comment-add {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    text-align: left;
    cursor: pointer;
}
.comment-text {
    color: inherit;
    font-style: italic;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
.comment-text:hover {
    text-decoration: underline dotted;
}
.comment-add {
    font-size: 12px;
    color: var(--iob-primary);
    opacity: 0.8;
}
.comment-add:hover {
    opacity: 1;
    text-decoration: underline;
}
.comment-edited {
    flex: none;
    font-size: 11px;
    color: var(--faint);
    cursor: help;
}
.editor {
    margin-top: 4px;
}
.list-note {
    padding: 12px 10px;
    text-align: center;
    font-size: 13px;
    color: var(--muted);
}
.list-note.error {
    color: var(--iob-error);
}
@container (max-width: 420px) {
    .entry {
        grid-template-columns: 48px minmax(0, 1fr);
        gap: 8px;
    }
    .entry-head {
        flex-wrap: wrap;
    }
}
`;function M(e){let t={en:{choose_instance:`Choose an instance of the Trips adapter in the settings`,no_objects:`%s tracks no object. Add a car, boat or person in its settings`,object_not_found:`%s has no object "%s"`,no_answer:`No answer from %s. Is the instance running?`,no_trips:`No trips yet`,loading:`Loading…`,object:`Object`,jr_start:`Departure`,jr_end:`Arrival`,jr_hourly:`Underway`,jr_engine_on:`Engine on`,jr_engine_off:`Engine off`,jr_anchor:`Anchored`,jr_anchor_up:`Anchor up`,jr_manual:`Entry`,jr_none:`No object keeps a journal. Switch it on in the settings of the instance: Objects, "Keep a journal"`,jr_no_entries:`No entries in %s`,jr_new:`New entry`,jr_add:`Add entry`,jr_comment_placeholder:`Comment (may stay empty)`,jr_edit:`Change the comment`,jr_add_comment:`Add a comment`,jr_save:`Save`,jr_cancel:`Cancel`,jr_export:`Export CSV`,jr_year:`Year`,jr_chain:`%s m chain`,jr_course:`course %s°`,jr_on:`on`,jr_off:`off`,jr_edited:`changed`,jr_earlier:`%s before: %s`},de:{choose_instance:`Instanz des Trips-Adapters in den Einstellungen wählen`,no_objects:`%s verfolgt kein Objekt. Ein Auto, Boot oder eine Person in den Einstellungen hinzufügen`,object_not_found:`%s hat kein Objekt „%s“`,no_answer:`Keine Antwort von %s. Läuft die Instanz?`,no_trips:`Noch keine Fahrten`,loading:`Wird geladen…`,object:`Objekt`,jr_start:`Abfahrt`,jr_end:`Ankunft`,jr_hourly:`Unterwegs`,jr_engine_on:`Motor an`,jr_engine_off:`Motor aus`,jr_anchor:`Geankert`,jr_anchor_up:`Anker auf`,jr_manual:`Eintrag`,jr_none:`Kein Objekt führt ein Logbuch. In den Einstellungen der Instanz einschalten: Objekte, "Logbuch führen"`,jr_no_entries:`Keine Einträge in %s`,jr_new:`Neuer Eintrag`,jr_add:`Eintragen`,jr_comment_placeholder:`Kommentar (darf leer bleiben)`,jr_edit:`Kommentar ändern`,jr_add_comment:`Kommentar schreiben`,jr_save:`Speichern`,jr_cancel:`Abbrechen`,jr_export:`CSV exportieren`,jr_year:`Jahr`,jr_chain:`%s m Kette`,jr_course:`Kurs %s°`,jr_on:`an`,jr_off:`aus`,jr_edited:`geändert`,jr_earlier:`%s vorher: %s`},ru:{choose_instance:`Выберите экземпляр адаптера Trips в настройках`,no_objects:`%s не отслеживает ни одного объекта. Добавьте автомобиль, лодку или человека в его настройках`,object_not_found:`В %s нет объекта «%s»`,no_answer:`Нет ответа от %s. Экземпляр запущен?`,no_trips:`Поездок пока нет`,loading:`Загрузка…`,object:`Объект`,jr_start:`Отправление`,jr_end:`Прибытие`,jr_hourly:`В пути`,jr_engine_on:`Двигатель вкл.`,jr_engine_off:`Двигатель выкл.`,jr_anchor:`На якоре`,jr_anchor_up:`Якорь поднят`,jr_manual:`Запись`,jr_none:`Ни один объект не ведёт бортовой журнал. Включите его в настройках экземпляра: Объекты, «Вести бортовой журнал»`,jr_no_entries:`Нет записей за %s`,jr_new:`Новая запись`,jr_add:`Записать`,jr_comment_placeholder:`Комментарий (можно оставить пустым)`,jr_edit:`Изменить комментарий`,jr_add_comment:`Добавить комментарий`,jr_save:`Сохранить`,jr_cancel:`Отмена`,jr_export:`Экспорт CSV`,jr_year:`Год`,jr_chain:`%s м цепи`,jr_course:`курс %s°`,jr_on:`вкл.`,jr_off:`выкл.`,jr_edited:`изменено`,jr_earlier:`%s ранее: %s`},pt:{choose_instance:`Escolha uma instância do adaptador Trips nas configurações`,no_objects:`%s não acompanha nenhum objeto. Adicione um carro, barco ou pessoa nas suas configurações`,object_not_found:`%s não tem o objeto "%s"`,no_answer:`Sem resposta de %s. A instância está em execução?`,no_trips:`Ainda sem viagens`,loading:`A carregar…`,object:`Objeto`,jr_start:`Partida`,jr_end:`Chegada`,jr_hourly:`Em viagem`,jr_engine_on:`Motor ligado`,jr_engine_off:`Motor desligado`,jr_anchor:`Fundeado`,jr_anchor_up:`Âncora levantada`,jr_manual:`Registo`,jr_none:`Nenhum objeto mantém um diário de viagem. Ative-o nas definições da instância: Objetos, "Manter um diário de viagem"`,jr_no_entries:`Sem registos em %s`,jr_new:`Novo registo`,jr_add:`Registar`,jr_comment_placeholder:`Comentário (pode ficar vazio)`,jr_edit:`Alterar o comentário`,jr_add_comment:`Escrever um comentário`,jr_save:`Guardar`,jr_cancel:`Cancelar`,jr_export:`Exportar CSV`,jr_year:`Ano`,jr_chain:`%s m de corrente`,jr_course:`rumo %s°`,jr_on:`ligado`,jr_off:`desligado`,jr_edited:`alterado`,jr_earlier:`%s antes: %s`},nl:{choose_instance:`Kies een instantie van de Trips-adapter in de instellingen`,no_objects:`%s volgt geen object. Voeg een auto, boot of persoon toe in de instellingen`,object_not_found:`%s heeft geen object "%s"`,no_answer:`Geen antwoord van %s. Draait de instantie?`,no_trips:`Nog geen ritten`,loading:`Laden…`,object:`Object`,jr_start:`Vertrek`,jr_end:`Aankomst`,jr_hourly:`Onderweg`,jr_engine_on:`Motor aan`,jr_engine_off:`Motor uit`,jr_anchor:`Geankerd`,jr_anchor_up:`Anker op`,jr_manual:`Notitie`,jr_none:`Geen object houdt een logboek bij. Zet het aan in de instellingen van de instantie: Objecten, "Logboek bijhouden"`,jr_no_entries:`Geen notities in %s`,jr_new:`Nieuwe notitie`,jr_add:`Noteren`,jr_comment_placeholder:`Opmerking (mag leeg blijven)`,jr_edit:`Opmerking wijzigen`,jr_add_comment:`Opmerking schrijven`,jr_save:`Opslaan`,jr_cancel:`Annuleren`,jr_export:`CSV exporteren`,jr_year:`Jaar`,jr_chain:`%s m ketting`,jr_course:`koers %s°`,jr_on:`aan`,jr_off:`uit`,jr_edited:`gewijzigd`,jr_earlier:`%s eerder: %s`},fr:{choose_instance:`Choisissez une instance de l'adaptateur Trips dans les paramètres`,no_objects:`%s ne suit aucun objet. Ajoutez une voiture, un bateau ou une personne dans ses paramètres`,object_not_found:`%s n'a pas d'objet « %s »`,no_answer:`Pas de réponse de %s. L'instance est-elle démarrée ?`,no_trips:`Aucun trajet pour l'instant`,loading:`Chargement…`,object:`Objet`,jr_start:`Départ`,jr_end:`Arrivée`,jr_hourly:`En route`,jr_engine_on:`Moteur en marche`,jr_engine_off:`Moteur arrêté`,jr_anchor:`Au mouillage`,jr_anchor_up:`Ancre levée`,jr_manual:`Entrée`,jr_none:`Aucun objet ne tient de journal de bord. Activez-le dans les réglages de l'instance : Objets, « Tenir un journal de bord »`,jr_no_entries:`Aucune entrée en %s`,jr_new:`Nouvelle entrée`,jr_add:`Inscrire`,jr_comment_placeholder:`Commentaire (peut rester vide)`,jr_edit:`Modifier le commentaire`,jr_add_comment:`Écrire un commentaire`,jr_save:`Enregistrer`,jr_cancel:`Annuler`,jr_export:`Exporter CSV`,jr_year:`Année`,jr_chain:`%s m de chaîne`,jr_course:`cap %s°`,jr_on:`marche`,jr_off:`arrêt`,jr_edited:`modifié`,jr_earlier:`%s avant : %s`},it:{choose_instance:`Scegli un'istanza dell'adattatore Trips nelle impostazioni`,no_objects:`%s non segue nessun oggetto. Aggiungi un'auto, una barca o una persona nelle sue impostazioni`,object_not_found:`%s non ha l'oggetto "%s"`,no_answer:`Nessuna risposta da %s. L'istanza è in esecuzione?`,no_trips:`Ancora nessun viaggio`,loading:`Caricamento…`,object:`Oggetto`,jr_start:`Partenza`,jr_end:`Arrivo`,jr_hourly:`In viaggio`,jr_engine_on:`Motore acceso`,jr_engine_off:`Motore spento`,jr_anchor:`All'ancora`,jr_anchor_up:`Ancora salpata`,jr_manual:`Annotazione`,jr_none:`Nessun oggetto tiene un giornale di bordo. Attivalo nelle impostazioni dell'istanza: Oggetti, "Tenere un giornale di bordo"`,jr_no_entries:`Nessuna annotazione nel %s`,jr_new:`Nuova annotazione`,jr_add:`Annotare`,jr_comment_placeholder:`Commento (può restare vuoto)`,jr_edit:`Modifica il commento`,jr_add_comment:`Scrivi un commento`,jr_save:`Salva`,jr_cancel:`Annulla`,jr_export:`Esporta CSV`,jr_year:`Anno`,jr_chain:`%s m di catena`,jr_course:`rotta %s°`,jr_on:`acceso`,jr_off:`spento`,jr_edited:`modificato`,jr_earlier:`%s prima: %s`},es:{choose_instance:`Elija una instancia del adaptador Trips en la configuración`,no_objects:`%s no sigue ningún objeto. Añada un coche, barco o persona en su configuración`,object_not_found:`%s no tiene el objeto "%s"`,no_answer:`Sin respuesta de %s. ¿Está la instancia en marcha?`,no_trips:`Todavía no hay viajes`,loading:`Cargando…`,object:`Objeto`,jr_start:`Salida`,jr_end:`Llegada`,jr_hourly:`En ruta`,jr_engine_on:`Motor encendido`,jr_engine_off:`Motor apagado`,jr_anchor:`Fondeado`,jr_anchor_up:`Ancla arriba`,jr_manual:`Anotación`,jr_none:`Ningún objeto lleva un cuaderno de bitácora. Actívelo en los ajustes de la instancia: Objetos, "Llevar un cuaderno de bitácora"`,jr_no_entries:`Sin anotaciones en %s`,jr_new:`Nueva anotación`,jr_add:`Anotar`,jr_comment_placeholder:`Comentario (puede quedar vacío)`,jr_edit:`Cambiar el comentario`,jr_add_comment:`Escribir un comentario`,jr_save:`Guardar`,jr_cancel:`Cancelar`,jr_export:`Exportar CSV`,jr_year:`Año`,jr_chain:`%s m de cadena`,jr_course:`rumbo %s°`,jr_on:`encendido`,jr_off:`apagado`,jr_edited:`modificado`,jr_earlier:`%s antes: %s`},pl:{choose_instance:`Wybierz instancję adaptera Trips w ustawieniach`,no_objects:`%s nie śledzi żadnego obiektu. Dodaj samochód, łódź lub osobę w jej ustawieniach`,object_not_found:`%s nie ma obiektu „%s”`,no_answer:`Brak odpowiedzi od %s. Czy instancja działa?`,no_trips:`Brak podróży`,loading:`Wczytywanie…`,object:`Obiekt`,jr_start:`Wyjazd`,jr_end:`Przyjazd`,jr_hourly:`W drodze`,jr_engine_on:`Silnik włączony`,jr_engine_off:`Silnik wyłączony`,jr_anchor:`Na kotwicy`,jr_anchor_up:`Kotwica w górze`,jr_manual:`Wpis`,jr_none:`Żaden obiekt nie prowadzi dziennika. Włącz go w ustawieniach instancji: Obiekty, "Prowadź dziennik"`,jr_no_entries:`Brak wpisów w %s`,jr_new:`Nowy wpis`,jr_add:`Zapisz wpis`,jr_comment_placeholder:`Komentarz (może pozostać pusty)`,jr_edit:`Zmień komentarz`,jr_add_comment:`Dodaj komentarz`,jr_save:`Zapisz`,jr_cancel:`Anuluj`,jr_export:`Eksportuj CSV`,jr_year:`Rok`,jr_chain:`%s m łańcucha`,jr_course:`kurs %s°`,jr_on:`wł.`,jr_off:`wył.`,jr_edited:`zmieniono`,jr_earlier:`%s wcześniej: %s`},uk:{choose_instance:`Виберіть екземпляр адаптера Trips у налаштуваннях`,no_objects:`%s не відстежує жодного об'єкта. Додайте автомобіль, човен чи людину в його налаштуваннях`,object_not_found:`У %s немає об'єкта «%s»`,no_answer:`Немає відповіді від %s. Екземпляр запущено?`,no_trips:`Поїздок ще немає`,loading:`Завантаження…`,object:`Об'єкт`,jr_start:`Відправлення`,jr_end:`Прибуття`,jr_hourly:`У дорозі`,jr_engine_on:`Двигун увімк.`,jr_engine_off:`Двигун вимк.`,jr_anchor:`На якорі`,jr_anchor_up:`Якір піднято`,jr_manual:`Запис`,jr_none:`Жоден об'єкт не веде бортовий журнал. Увімкніть його в налаштуваннях екземпляра: Об'єкти, «Вести бортовий журнал»`,jr_no_entries:`Немає записів за %s`,jr_new:`Новий запис`,jr_add:`Записати`,jr_comment_placeholder:`Коментар (можна залишити порожнім)`,jr_edit:`Змінити коментар`,jr_add_comment:`Додати коментар`,jr_save:`Зберегти`,jr_cancel:`Скасувати`,jr_export:`Експорт CSV`,jr_year:`Рік`,jr_chain:`%s м ланцюга`,jr_course:`курс %s°`,jr_on:`увімк.`,jr_off:`вимк.`,jr_edited:`змінено`,jr_earlier:`%s раніше: %s`},"zh-cn":{choose_instance:`请在设置中选择 Trips 适配器实例`,no_objects:`%s 没有跟踪任何对象。请在其设置中添加汽车、船只或人员`,object_not_found:`%s 中没有对象“%s”`,no_answer:`%s 没有响应。实例是否正在运行？`,no_trips:`暂无行程`,loading:`加载中…`,object:`对象`,jr_start:`出发`,jr_end:`到达`,jr_hourly:`途中`,jr_engine_on:`发动机启动`,jr_engine_off:`发动机关闭`,jr_anchor:`已抛锚`,jr_anchor_up:`起锚`,jr_manual:`记录`,jr_none:`没有对象记录日志。请在实例设置中开启：对象，“记录日志”`,jr_no_entries:`%s 年没有记录`,jr_new:`新记录`,jr_add:`添加记录`,jr_comment_placeholder:`备注（可留空）`,jr_edit:`修改备注`,jr_add_comment:`添加备注`,jr_save:`保存`,jr_cancel:`取消`,jr_export:`导出 CSV`,jr_year:`年份`,jr_chain:`锚链 %s 米`,jr_course:`航向 %s°`,jr_on:`开`,jr_off:`关`,jr_edited:`已修改`,jr_earlier:`%s 之前：%s`}}[e]||{},n={en:{choose_instance:`Choose an instance of the Trips adapter in the settings`,no_objects:`%s tracks no object. Add a car, boat or person in its settings`,object_not_found:`%s has no object "%s"`,no_answer:`No answer from %s. Is the instance running?`,no_trips:`No trips yet`,loading:`Loading…`,object:`Object`,jr_start:`Departure`,jr_end:`Arrival`,jr_hourly:`Underway`,jr_engine_on:`Engine on`,jr_engine_off:`Engine off`,jr_anchor:`Anchored`,jr_anchor_up:`Anchor up`,jr_manual:`Entry`,jr_none:`No object keeps a journal. Switch it on in the settings of the instance: Objects, "Keep a journal"`,jr_no_entries:`No entries in %s`,jr_new:`New entry`,jr_add:`Add entry`,jr_comment_placeholder:`Comment (may stay empty)`,jr_edit:`Change the comment`,jr_add_comment:`Add a comment`,jr_save:`Save`,jr_cancel:`Cancel`,jr_export:`Export CSV`,jr_year:`Year`,jr_chain:`%s m chain`,jr_course:`course %s°`,jr_on:`on`,jr_off:`off`,jr_edited:`changed`,jr_earlier:`%s before: %s`},de:{choose_instance:`Instanz des Trips-Adapters in den Einstellungen wählen`,no_objects:`%s verfolgt kein Objekt. Ein Auto, Boot oder eine Person in den Einstellungen hinzufügen`,object_not_found:`%s hat kein Objekt „%s“`,no_answer:`Keine Antwort von %s. Läuft die Instanz?`,no_trips:`Noch keine Fahrten`,loading:`Wird geladen…`,object:`Objekt`,jr_start:`Abfahrt`,jr_end:`Ankunft`,jr_hourly:`Unterwegs`,jr_engine_on:`Motor an`,jr_engine_off:`Motor aus`,jr_anchor:`Geankert`,jr_anchor_up:`Anker auf`,jr_manual:`Eintrag`,jr_none:`Kein Objekt führt ein Logbuch. In den Einstellungen der Instanz einschalten: Objekte, "Logbuch führen"`,jr_no_entries:`Keine Einträge in %s`,jr_new:`Neuer Eintrag`,jr_add:`Eintragen`,jr_comment_placeholder:`Kommentar (darf leer bleiben)`,jr_edit:`Kommentar ändern`,jr_add_comment:`Kommentar schreiben`,jr_save:`Speichern`,jr_cancel:`Abbrechen`,jr_export:`CSV exportieren`,jr_year:`Jahr`,jr_chain:`%s m Kette`,jr_course:`Kurs %s°`,jr_on:`an`,jr_off:`aus`,jr_edited:`geändert`,jr_earlier:`%s vorher: %s`},ru:{choose_instance:`Выберите экземпляр адаптера Trips в настройках`,no_objects:`%s не отслеживает ни одного объекта. Добавьте автомобиль, лодку или человека в его настройках`,object_not_found:`В %s нет объекта «%s»`,no_answer:`Нет ответа от %s. Экземпляр запущен?`,no_trips:`Поездок пока нет`,loading:`Загрузка…`,object:`Объект`,jr_start:`Отправление`,jr_end:`Прибытие`,jr_hourly:`В пути`,jr_engine_on:`Двигатель вкл.`,jr_engine_off:`Двигатель выкл.`,jr_anchor:`На якоре`,jr_anchor_up:`Якорь поднят`,jr_manual:`Запись`,jr_none:`Ни один объект не ведёт бортовой журнал. Включите его в настройках экземпляра: Объекты, «Вести бортовой журнал»`,jr_no_entries:`Нет записей за %s`,jr_new:`Новая запись`,jr_add:`Записать`,jr_comment_placeholder:`Комментарий (можно оставить пустым)`,jr_edit:`Изменить комментарий`,jr_add_comment:`Добавить комментарий`,jr_save:`Сохранить`,jr_cancel:`Отмена`,jr_export:`Экспорт CSV`,jr_year:`Год`,jr_chain:`%s м цепи`,jr_course:`курс %s°`,jr_on:`вкл.`,jr_off:`выкл.`,jr_edited:`изменено`,jr_earlier:`%s ранее: %s`},pt:{choose_instance:`Escolha uma instância do adaptador Trips nas configurações`,no_objects:`%s não acompanha nenhum objeto. Adicione um carro, barco ou pessoa nas suas configurações`,object_not_found:`%s não tem o objeto "%s"`,no_answer:`Sem resposta de %s. A instância está em execução?`,no_trips:`Ainda sem viagens`,loading:`A carregar…`,object:`Objeto`,jr_start:`Partida`,jr_end:`Chegada`,jr_hourly:`Em viagem`,jr_engine_on:`Motor ligado`,jr_engine_off:`Motor desligado`,jr_anchor:`Fundeado`,jr_anchor_up:`Âncora levantada`,jr_manual:`Registo`,jr_none:`Nenhum objeto mantém um diário de viagem. Ative-o nas definições da instância: Objetos, "Manter um diário de viagem"`,jr_no_entries:`Sem registos em %s`,jr_new:`Novo registo`,jr_add:`Registar`,jr_comment_placeholder:`Comentário (pode ficar vazio)`,jr_edit:`Alterar o comentário`,jr_add_comment:`Escrever um comentário`,jr_save:`Guardar`,jr_cancel:`Cancelar`,jr_export:`Exportar CSV`,jr_year:`Ano`,jr_chain:`%s m de corrente`,jr_course:`rumo %s°`,jr_on:`ligado`,jr_off:`desligado`,jr_edited:`alterado`,jr_earlier:`%s antes: %s`},nl:{choose_instance:`Kies een instantie van de Trips-adapter in de instellingen`,no_objects:`%s volgt geen object. Voeg een auto, boot of persoon toe in de instellingen`,object_not_found:`%s heeft geen object "%s"`,no_answer:`Geen antwoord van %s. Draait de instantie?`,no_trips:`Nog geen ritten`,loading:`Laden…`,object:`Object`,jr_start:`Vertrek`,jr_end:`Aankomst`,jr_hourly:`Onderweg`,jr_engine_on:`Motor aan`,jr_engine_off:`Motor uit`,jr_anchor:`Geankerd`,jr_anchor_up:`Anker op`,jr_manual:`Notitie`,jr_none:`Geen object houdt een logboek bij. Zet het aan in de instellingen van de instantie: Objecten, "Logboek bijhouden"`,jr_no_entries:`Geen notities in %s`,jr_new:`Nieuwe notitie`,jr_add:`Noteren`,jr_comment_placeholder:`Opmerking (mag leeg blijven)`,jr_edit:`Opmerking wijzigen`,jr_add_comment:`Opmerking schrijven`,jr_save:`Opslaan`,jr_cancel:`Annuleren`,jr_export:`CSV exporteren`,jr_year:`Jaar`,jr_chain:`%s m ketting`,jr_course:`koers %s°`,jr_on:`aan`,jr_off:`uit`,jr_edited:`gewijzigd`,jr_earlier:`%s eerder: %s`},fr:{choose_instance:`Choisissez une instance de l'adaptateur Trips dans les paramètres`,no_objects:`%s ne suit aucun objet. Ajoutez une voiture, un bateau ou une personne dans ses paramètres`,object_not_found:`%s n'a pas d'objet « %s »`,no_answer:`Pas de réponse de %s. L'instance est-elle démarrée ?`,no_trips:`Aucun trajet pour l'instant`,loading:`Chargement…`,object:`Objet`,jr_start:`Départ`,jr_end:`Arrivée`,jr_hourly:`En route`,jr_engine_on:`Moteur en marche`,jr_engine_off:`Moteur arrêté`,jr_anchor:`Au mouillage`,jr_anchor_up:`Ancre levée`,jr_manual:`Entrée`,jr_none:`Aucun objet ne tient de journal de bord. Activez-le dans les réglages de l'instance : Objets, « Tenir un journal de bord »`,jr_no_entries:`Aucune entrée en %s`,jr_new:`Nouvelle entrée`,jr_add:`Inscrire`,jr_comment_placeholder:`Commentaire (peut rester vide)`,jr_edit:`Modifier le commentaire`,jr_add_comment:`Écrire un commentaire`,jr_save:`Enregistrer`,jr_cancel:`Annuler`,jr_export:`Exporter CSV`,jr_year:`Année`,jr_chain:`%s m de chaîne`,jr_course:`cap %s°`,jr_on:`marche`,jr_off:`arrêt`,jr_edited:`modifié`,jr_earlier:`%s avant : %s`},it:{choose_instance:`Scegli un'istanza dell'adattatore Trips nelle impostazioni`,no_objects:`%s non segue nessun oggetto. Aggiungi un'auto, una barca o una persona nelle sue impostazioni`,object_not_found:`%s non ha l'oggetto "%s"`,no_answer:`Nessuna risposta da %s. L'istanza è in esecuzione?`,no_trips:`Ancora nessun viaggio`,loading:`Caricamento…`,object:`Oggetto`,jr_start:`Partenza`,jr_end:`Arrivo`,jr_hourly:`In viaggio`,jr_engine_on:`Motore acceso`,jr_engine_off:`Motore spento`,jr_anchor:`All'ancora`,jr_anchor_up:`Ancora salpata`,jr_manual:`Annotazione`,jr_none:`Nessun oggetto tiene un giornale di bordo. Attivalo nelle impostazioni dell'istanza: Oggetti, "Tenere un giornale di bordo"`,jr_no_entries:`Nessuna annotazione nel %s`,jr_new:`Nuova annotazione`,jr_add:`Annotare`,jr_comment_placeholder:`Commento (può restare vuoto)`,jr_edit:`Modifica il commento`,jr_add_comment:`Scrivi un commento`,jr_save:`Salva`,jr_cancel:`Annulla`,jr_export:`Esporta CSV`,jr_year:`Anno`,jr_chain:`%s m di catena`,jr_course:`rotta %s°`,jr_on:`acceso`,jr_off:`spento`,jr_edited:`modificato`,jr_earlier:`%s prima: %s`},es:{choose_instance:`Elija una instancia del adaptador Trips en la configuración`,no_objects:`%s no sigue ningún objeto. Añada un coche, barco o persona en su configuración`,object_not_found:`%s no tiene el objeto "%s"`,no_answer:`Sin respuesta de %s. ¿Está la instancia en marcha?`,no_trips:`Todavía no hay viajes`,loading:`Cargando…`,object:`Objeto`,jr_start:`Salida`,jr_end:`Llegada`,jr_hourly:`En ruta`,jr_engine_on:`Motor encendido`,jr_engine_off:`Motor apagado`,jr_anchor:`Fondeado`,jr_anchor_up:`Ancla arriba`,jr_manual:`Anotación`,jr_none:`Ningún objeto lleva un cuaderno de bitácora. Actívelo en los ajustes de la instancia: Objetos, "Llevar un cuaderno de bitácora"`,jr_no_entries:`Sin anotaciones en %s`,jr_new:`Nueva anotación`,jr_add:`Anotar`,jr_comment_placeholder:`Comentario (puede quedar vacío)`,jr_edit:`Cambiar el comentario`,jr_add_comment:`Escribir un comentario`,jr_save:`Guardar`,jr_cancel:`Cancelar`,jr_export:`Exportar CSV`,jr_year:`Año`,jr_chain:`%s m de cadena`,jr_course:`rumbo %s°`,jr_on:`encendido`,jr_off:`apagado`,jr_edited:`modificado`,jr_earlier:`%s antes: %s`},pl:{choose_instance:`Wybierz instancję adaptera Trips w ustawieniach`,no_objects:`%s nie śledzi żadnego obiektu. Dodaj samochód, łódź lub osobę w jej ustawieniach`,object_not_found:`%s nie ma obiektu „%s”`,no_answer:`Brak odpowiedzi od %s. Czy instancja działa?`,no_trips:`Brak podróży`,loading:`Wczytywanie…`,object:`Obiekt`,jr_start:`Wyjazd`,jr_end:`Przyjazd`,jr_hourly:`W drodze`,jr_engine_on:`Silnik włączony`,jr_engine_off:`Silnik wyłączony`,jr_anchor:`Na kotwicy`,jr_anchor_up:`Kotwica w górze`,jr_manual:`Wpis`,jr_none:`Żaden obiekt nie prowadzi dziennika. Włącz go w ustawieniach instancji: Obiekty, "Prowadź dziennik"`,jr_no_entries:`Brak wpisów w %s`,jr_new:`Nowy wpis`,jr_add:`Zapisz wpis`,jr_comment_placeholder:`Komentarz (może pozostać pusty)`,jr_edit:`Zmień komentarz`,jr_add_comment:`Dodaj komentarz`,jr_save:`Zapisz`,jr_cancel:`Anuluj`,jr_export:`Eksportuj CSV`,jr_year:`Rok`,jr_chain:`%s m łańcucha`,jr_course:`kurs %s°`,jr_on:`wł.`,jr_off:`wył.`,jr_edited:`zmieniono`,jr_earlier:`%s wcześniej: %s`},uk:{choose_instance:`Виберіть екземпляр адаптера Trips у налаштуваннях`,no_objects:`%s не відстежує жодного об'єкта. Додайте автомобіль, човен чи людину в його налаштуваннях`,object_not_found:`У %s немає об'єкта «%s»`,no_answer:`Немає відповіді від %s. Екземпляр запущено?`,no_trips:`Поїздок ще немає`,loading:`Завантаження…`,object:`Об'єкт`,jr_start:`Відправлення`,jr_end:`Прибуття`,jr_hourly:`У дорозі`,jr_engine_on:`Двигун увімк.`,jr_engine_off:`Двигун вимк.`,jr_anchor:`На якорі`,jr_anchor_up:`Якір піднято`,jr_manual:`Запис`,jr_none:`Жоден об'єкт не веде бортовий журнал. Увімкніть його в налаштуваннях екземпляра: Об'єкти, «Вести бортовий журнал»`,jr_no_entries:`Немає записів за %s`,jr_new:`Новий запис`,jr_add:`Записати`,jr_comment_placeholder:`Коментар (можна залишити порожнім)`,jr_edit:`Змінити коментар`,jr_add_comment:`Додати коментар`,jr_save:`Зберегти`,jr_cancel:`Скасувати`,jr_export:`Експорт CSV`,jr_year:`Рік`,jr_chain:`%s м ланцюга`,jr_course:`курс %s°`,jr_on:`увімк.`,jr_off:`вимк.`,jr_edited:`змінено`,jr_earlier:`%s раніше: %s`},"zh-cn":{choose_instance:`请在设置中选择 Trips 适配器实例`,no_objects:`%s 没有跟踪任何对象。请在其设置中添加汽车、船只或人员`,object_not_found:`%s 中没有对象“%s”`,no_answer:`%s 没有响应。实例是否正在运行？`,no_trips:`暂无行程`,loading:`加载中…`,object:`对象`,jr_start:`出发`,jr_end:`到达`,jr_hourly:`途中`,jr_engine_on:`发动机启动`,jr_engine_off:`发动机关闭`,jr_anchor:`已抛锚`,jr_anchor_up:`起锚`,jr_manual:`记录`,jr_none:`没有对象记录日志。请在实例设置中开启：对象，“记录日志”`,jr_no_entries:`%s 年没有记录`,jr_new:`新记录`,jr_add:`添加记录`,jr_comment_placeholder:`备注（可留空）`,jr_edit:`修改备注`,jr_add_comment:`添加备注`,jr_save:`保存`,jr_cancel:`取消`,jr_export:`导出 CSV`,jr_year:`年份`,jr_chain:`锚链 %s 米`,jr_course:`航向 %s°`,jr_on:`开`,jr_off:`关`,jr_edited:`已修改`,jr_earlier:`%s 之前：%s`}}.en||{};return(e,...r)=>{let i=t[e]||n[e]||e;for(let e of r)i=i.replace(`%s`,String(e));return i}}function N(e){return e===`zh-cn`?`zh-CN`:e||`en`}var se=15e3,P=class extends Error{instance;constructor(e){super(`No answer from ${e}`),this.instance=e}};async function F(e,t,n,r){let i,a=new Promise((e,n)=>{i=window.setTimeout(()=>n(new P(t)),se)});try{let i=await Promise.race([e.sendTo(t,n,r),a]);if(i&&typeof i==`object`&&!Array.isArray(i)&&`error`in i)throw Error(String(i.error));return i}finally{window.clearTimeout(i)}}async function ce(e,t){let n=await F(e,t,`getObjects`);return Array.isArray(n)?n.filter(e=>e&&typeof e.id==`string`&&e.id):[]}function I(e,t){if(!t)return e[0]||null;let n=t.toLowerCase();return e.find(e=>e.id===t||e.name===t)||e.find(e=>e.id.toLowerCase()===n||String(e.name).toLowerCase()===n)||null}async function le(e,t,n,r){let i=await F(e,t,`getJournal`,{object:n,year:r});return Array.isArray(i)?i:[]}async function L(e,t,n,r){await F(e,t,`addJournalEntry`,{object:n,comment:r})}async function R(e,t,n,r,i){return(await F(e,t,`updateJournalEntry`,{object:n,id:r,comment:i})).result}async function z(e,t,n,r){let i=await F(e,t,`exportJournal`,{object:n,year:r});return String(i?.result??``)}function B(e,t,n){try{return e.toLocaleString(N(n),{minimumFractionDigits:t,maximumFractionDigits:t})}catch{return e.toFixed(t)}}function V(e,t,n){return`${B(e,Math.abs(e)<10?2:1,n)} ${t}`}function H(e,t,n){return`${B(e,+(Math.abs(e)<10),n)} ${t}`}var U={day:`d`,hour:`h`,minute:`min`,second:`s`};function W(e,t,n){try{return new Intl.NumberFormat(N(n),{style:`unit`,unit:t,unitDisplay:`short`}).format(e)}catch{return`${e} ${U[t]}`}}function ue(e,t){let n=Math.max(0,Math.round(e));if(n<60)return W(n,`second`,t);let r=Math.round(n/60);if(r<60)return W(r,`minute`,t);let i=Math.floor(r/60),a=r%60;return a?`${W(i,`hour`,t)} ${W(a,`minute`,t)}`:W(i,`hour`,t)}function G(e,t){return new Date(e).toLocaleTimeString(N(t),{hour:`2-digit`,minute:`2-digit`})}function K(e){let t=new Date(e);return new Date(t.getFullYear(),t.getMonth(),t.getDate()).getTime()}function q(e,t){let n=N(t),r=Math.round((K(Date.now())-K(e))/864e5);if(r===0||r===1)try{let e=new Intl.RelativeTimeFormat(n,{numeric:`auto`}).format(-r,`day`);return e.charAt(0).toLocaleUpperCase(n)+e.slice(1)}catch{}let i=new Date(e);return i.toLocaleDateString(n,{weekday:`short`,day:`numeric`,month:`short`,year:i.getFullYear()===(/* @__PURE__ */ new Date()).getFullYear()?void 0:`numeric`})}function de(e){return K(e)}var fe={map:`M20.5 3l-.16.03L15 5.1 9 3 3.36 4.9c-.21.07-.36.25-.36.48V20.5c0 .28.22.5.5.5l.16-.03L9 18.9l6 2.1 5.64-1.9c.21-.07.36-.25.36-.48V3.5c0-.28-.22-.5-.5-.5M15 19l-6-2.11V5l6 2.11z`,route:`M19 15.18V7c0-2.21-1.79-4-4-4s-4 1.79-4 4v10c0 1.1-.9 2-2 2s-2-.9-2-2V8.82C8.16 8.4 9 7.3 9 6c0-1.66-1.34-3-3-3S3 4.34 3 6c0 1.3.84 2.4 2 2.82V17c0 2.21 1.79 4 4 4s4-1.79 4-4V7c0-1.1.9-2 2-2s2 .9 2 2v8.18c-1.16.41-2 1.51-2 2.82 0 1.66 1.34 3 3 3s3-1.34 3-3c0-1.3-.84-2.4-2-2.82`,pulse:`M9.3 20.6 6.8 13H2v-2h6.2l1.2 3.6 4.2-11.9L16.2 11H22v2h-7.2l-1.1-3.3z`};function pe({text:e,icon:r,editMode:i}){return/* @__PURE__ */ n(`div`,{className:`hint${i?` edit`:``}`,children:[/* @__PURE__ */ t(`svg`,{viewBox:`0 0 24 24`,"aria-hidden":`true`,children:/* @__PURE__ */ t(`path`,{d:fe[r]})}),/* @__PURE__ */ t(`span`,{children:e})]})}function me(e){let t=String(e??``).trim().match(/^(?:system\.adapter\.)?(?:trips\.)?(\d+)$/);return t?`trips.${t[1]}`:null}function J(e){let t=String(e.object??``).trim(),n=t.match(/^trips\.(\d+)\.([^.]+)/);return n?{instance:`trips.${n[1]}`,object:n[2]}:{instance:me(e.instance),object:t}}var Y=3e4,X=1e3,Z=.8,he=class extends ie{root;inDialog=!1;#e=!1;#t=null;#n=/* @__PURE__ */ new Set;constructor(t){super();let n=this.attachShadow({mode:`open`}),r=document.createElement(`style`);r.textContent=t;let i=document.createElement(`div`);i.className=`mount`,n.append(r,i),this.root=e(i)}disconnectedCallback(){super.disconnectedCallback();for(let e of this.#n)window.clearTimeout(e);this.#n.clear()}get word(){return M(this.systemLang)}refresh(){this.settings=this.settings}later(e){let t=window.setTimeout(()=>{this.#n.delete(t),this.refresh()},e);this.#n.add(t)}errorText(e){return e instanceof P?this.word(`no_answer`,e.instance):e instanceof Error?e.message:String(e)}getObjectsTarget(e){let t=this.word,{instance:n,object:r}=J(e);if(!n)return{status:`hint`,text:t(`choose_instance`)};let i=this.#t;return!this.socket||i?.instance!==n||i.socket!==this.socket?{status:`loading`,instance:n}:i.error?{status:`hint`,text:i.error}:i.objects?i.objects.length?{status:`ok`,instance:n,objects:i.objects,object:r}:{status:`hint`,text:t(`no_objects`,n)}:{status:`loading`,instance:n}}getTarget(e){let t=this.getObjectsTarget(e);if(t.status!==`ok`)return t;let n=I(t.objects,t.object);return n?{status:`ok`,instance:t.instance,object:n}:{status:`hint`,text:this.word(`object_not_found`,t.instance,t.object)}}liveValue(e){return t=>this.states[`${e}.live.${t}`]?.val}loadObjects(){let e=this.socket,{instance:t}=J(this.settings);if(!e||!t)return;let n=this.#t;if(n?.instance===t&&n.socket===e&&(!n.error||Date.now()-n.failedAt<3e4))return;let r={instance:t,socket:e,objects:null,error:null,failedAt:0};this.#t=r,ce(e,t).then(e=>{this.#t===r&&(r.objects=e,this.refresh())}).catch(e=>{this.#t===r&&(r.error=this.errorText(e),r.failedAt=Date.now(),this.refresh(),this.later(Y))})}largeOnClick(e){if(!(this.editMode||this.inDialog||this.settings.openLarge===!1))return()=>{let{width:t,height:n}=this.getBoundingClientRect(),r=Math.min(X,window.innerWidth-32),i=Math.min(720,window.innerHeight-160);(t<r*Z||n<i*Z)&&this.openLarge(e)}}async openLarge(e){if(this.#e||!this.socket)return;this.#e=!0;let t=document.createElement(this.localName);t.inDialog=!0,t.socket=this.socket,t.theme=this.theme,t.settings={...this.settings},t.style.cssText=`display: block; width: 100%; height: 100%; min-height: min(560px, calc(100vh - 220px));`;try{await this.openDialog({title:e,element:t,width:X,height:720})}catch(e){console.warn(`[trips] cannot open the dialog: ${e instanceof Error?e.message:String(e)}`)}finally{this.#e=!1}}renderHint(e,n){return/* @__PURE__ */ t(pe,{text:e,icon:n,editMode:this.editMode})}},Q=`iob-trips-journal.`,ge=6,_e={start:`jr_start`,end:`jr_end`,hourly:`jr_hourly`,engineOn:`jr_engine_on`,engineOff:`jr_engine_off`,anchor:`jr_anchor`,anchorUp:`jr_anchor_up`,manual:`jr_manual`},ve={start:`⇥`,end:`⇤`,hourly:`◷`,engineOn:`⚙︎`,engineOff:`⚙︎`,anchor:`⚓︎`,anchorUp:`⚓︎`,manual:`✎`};function ye(e){try{return window.localStorage.getItem(e)}catch{return null}}function be(e,t){try{window.localStorage.setItem(e,t)}catch{}}function xe(e){let t=[];for(let n of e){let e=de(n.ts),r=t[t.length-1];r?.day!==e&&(r={day:e,entries:[]},t.push(r)),r.entries.push(n)}return t}function $(e,t,n,r){if(!n)return`${B(e,5,r)}, ${B(t,5,r)}`;let i=(e,t,n,i)=>{let a=Math.abs(e),o=Math.floor(a),s=Math.round((a-o)*60*100)/100;s>=60&&(o+=1,s=0);let c=B(s,2,r).padStart(5,`0`);return`${String(o).padStart(i,`0`)}°${c}' ${e<0?n:t}`};return`${i(e,`N`,`S`,2)}  ${i(t,`E`,`W`,3)}`}function Se(e,t,n,r){let i=e.value,a;return a=typeof i==`number`?B(i,Math.min(6,(String(i).split(`.`)[1]||``).length),t):typeof i==`boolean`?i?n:r:i,e.unit?e.unit===`°`?`${a}°`:`${a} ${e.unit}`:a}ae(E,class extends he{#e=null;#t=(/* @__PURE__ */ new Date()).getFullYear();#n=null;#r=null;#i={open:!1,text:``,saving:!1,error:null};#a=!1;#o=null;constructor(){super(j)}getStateIds(e){let t=this.#s(e);return t.status===`ok`?[`${t.instance}.${t.object.id}.journal.last`]:[]}#s(e){let t=this.getObjectsTarget(e);if(t.status!==`ok`)return t;let{instance:n}=t,r=t.objects.filter(e=>e.journal);if(t.object){let e=I(t.objects,t.object);return e?e.journal?{status:`ok`,instance:n,objects:r,object:e,choose:!1}:{status:`hint`,text:this.word(`jr_none`)}:{status:`hint`,text:this.word(`object_not_found`,n,t.object)}}if(!r.length)return{status:`hint`,text:this.word(`jr_none`)};this.#e?.instance!==n&&(this.#e={instance:n,id:ye(`${Q}${n}`)});let i=this.#e.id;return{status:`ok`,instance:n,objects:r,object:i&&r.find(e=>e.id===i)||r[0],choose:r.length>1}}#c(e,t){this.#e={instance:e,id:t},this.#r=null,be(`${Q}${e}`,t),this.refresh()}#l(e){this.#t=e,this.#r=null,this.refresh()}#u(e,t){let n=this.socket;if(!n)return null;let r=this.#t,i=`${e}.${t.id}|${r}`,a=this.states[`${e}.${t.id}.journal.last`],o=String(a?.val??``),s=this.#n;return s?.key!==i||s.socket!==n?(s={key:i,instance:e,object:t.id,year:r,socket:n,last:o,entries:[],reading:!1,loaded:!1,error:null,failedAt:0},this.#n=s,this.#d(s),s):(s.reading||(a!==void 0&&o!==s.last?(s.last=o,this.#d(s)):s.error&&Date.now()-s.failedAt>=3e4&&this.#d(s)),s)}#d(e){e.reading=!0,e.error=null,le(e.socket,e.instance,e.object,e.year).then(t=>{this.#n===e&&(e.reading=!1,e.loaded=!0,e.entries=t,this.refresh())},t=>{this.#n===e&&(e.reading=!1,e.error=this.errorText(t),e.failedAt=Date.now(),this.refresh(),this.later(Y))})}#f(e){let t=this.#i;t.saving||(t.saving=!0,t.error=null,this.refresh(),L(e.socket,e.instance,e.object,t.text.trim()).then(()=>{this.#i={open:!1,text:``,saving:!1,error:null},this.#t=(/* @__PURE__ */ new Date()).getFullYear(),this.refresh()},e=>{t.saving=!1,t.error=this.errorText(e),this.refresh()}))}#p(e){let t=this.#r;t&&!t.saving&&(t.saving=!0,t.error=null,this.refresh(),R(e.socket,e.instance,e.object,t.id,t.text).then(n=>{this.#r===t&&(this.#r=null),this.#n===e&&n&&(e.entries=e.entries.map(e=>e.id===n.id?n:e)),this.refresh()},e=>{t.saving=!1,t.error=this.errorText(e),this.refresh()}))}#m(e,t){this.#a||(this.#a=!0,this.#o=null,this.refresh(),z(e.socket,e.instance,e.object,e.year).then(n=>{this.#a=!1;let r=URL.createObjectURL(new Blob([n],{type:`text/csv;charset=utf-8`})),i=document.createElement(`a`);i.href=r,i.download=`${t.name.replace(/[\\/:*?"<>|]+/g,`_`)}-${e.year}.csv`,document.body.append(i),i.click(),i.remove(),window.setTimeout(()=>URL.revokeObjectURL(r),1e4),this.refresh()},e=>{this.#a=!1,this.#o=this.errorText(e),this.refresh()}))}render(){this.loadObjects();let e=this.#s(this.settings);if(e.status===`hint`){this.root.render(this.renderHint(e.text,`route`));return}if(e.status===`loading`){this.root.render(/* @__PURE__ */ t(`div`,{className:`root`}));return}let{instance:r,object:i}=e,a=this.#u(r,i);this.root.render(/* @__PURE__ */ n(`div`,{className:`root journal${this.editMode?` edit`:``}`,children:[this.#h(e,a),this.#i.open&&a?this.#g(a):null,/* @__PURE__ */ t(`div`,{className:`journal-list`,children:this.#_(i,a)})]}))}#h(e,r){let i=this.word,{instance:a,objects:o,object:s}=e,c=(/* @__PURE__ */ new Date()).getFullYear(),l=Array.from({length:ge},(e,t)=>c-t);return l.includes(this.#t)||l.push(this.#t),/* @__PURE__ */ n(`div`,{className:`journal-bar`,children:[e.choose?/* @__PURE__ */ t(`select`,{className:`object-select`,"aria-label":i(`object`),title:i(`object`),value:s.id,onChange:e=>this.#c(a,e.target.value),children:o.map(e=>/* @__PURE__ */ t(`option`,{value:e.id,children:e.name},e.id))}):null,/* @__PURE__ */ t(`select`,{className:`object-select year-select`,"aria-label":i(`jr_year`),title:i(`jr_year`),value:this.#t,onChange:e=>this.#l(parseInt(e.target.value,10)),children:l.map(e=>/* @__PURE__ */ t(`option`,{value:e,children:e},e))}),/* @__PURE__ */ t(`span`,{className:`bar-space`}),this.#o?/* @__PURE__ */ t(`span`,{className:`bar-error ellipsis`,children:this.#o}):null,/* @__PURE__ */ t(`button`,{type:`button`,className:`bar-button`,disabled:!r||this.#a,onClick:()=>r&&this.#m(r,s),children:i(`jr_export`)}),/* @__PURE__ */ t(`button`,{type:`button`,className:`bar-button primary`,disabled:!r||this.#i.open,onClick:()=>{this.#i.open=!0,this.refresh()},children:i(`jr_new`)})]})}#g(e){let r=this.word,i=this.#i;return/* @__PURE__ */ n(`div`,{className:`draft`,children:[/* @__PURE__ */ t(`textarea`,{rows:2,autoFocus:!0,defaultValue:i.text,placeholder:r(`jr_comment_placeholder`),"aria-label":r(`jr_comment_placeholder`),disabled:i.saving,onChange:e=>{i.text=e.target.value},onKeyDown:t=>{t.key===`Enter`&&(t.ctrlKey||t.metaKey)?(t.preventDefault(),this.#f(e)):t.key===`Escape`&&(this.#i={open:!1,text:``,saving:!1,error:null},this.refresh())}}),/* @__PURE__ */ n(`div`,{className:`draft-buttons`,children:[i.error?/* @__PURE__ */ t(`span`,{className:`bar-error ellipsis`,children:i.error}):null,/* @__PURE__ */ t(`button`,{type:`button`,className:`bar-button`,disabled:i.saving,onClick:()=>{this.#i={open:!1,text:``,saving:!1,error:null},this.refresh()},children:r(`jr_cancel`)}),/* @__PURE__ */ t(`button`,{type:`button`,className:`bar-button primary`,disabled:i.saving,onClick:()=>this.#f(e),children:r(`jr_add`)})]})]})}#_(e,r){let i=this.word,a=this.systemLang;return!r||!r.loaded&&r.reading?/* @__PURE__ */ t(`div`,{className:`list-note`,children:i(`loading`)}):r.error&&!r.loaded?/* @__PURE__ */ t(`div`,{className:`list-note error`,children:r.error}):r.entries.length?xe(r.entries).map(i=>/* @__PURE__ */ n(`div`,{className:`day`,role:`group`,"aria-label":q(i.day,a),children:[/* @__PURE__ */ n(`div`,{className:`day-header`,children:[/* @__PURE__ */ t(`span`,{children:q(i.day,a)}),/* @__PURE__ */ t(`span`,{className:`day-sum`,children:i.entries.length})]}),i.entries.map(t=>this.#v(e,r,t))]},i.day)):/* @__PURE__ */ t(`div`,{className:`list-note`,children:i(`jr_no_entries`,r.year)})}#v(e,r,i){let a=this.word,o=this.systemLang,s=[];typeof i.speed==`number`&&i.event!==`anchor`&&s.push(H(i.speed,e.speedUnit,o)),typeof i.course==`number`&&s.push(a(`jr_course`,Math.round(i.course))),typeof i.distance==`number`&&i.event!==`start`&&i.distance>0&&s.push(V(i.distance,e.distanceUnit,o)),typeof i.duration==`number`&&(i.event===`end`||i.event===`hourly`)&&s.push(ue(i.duration/1e3,o)),typeof i.engine==`boolean`&&i.event!==`engineOn`&&i.event!==`engineOff`&&s.push(a(i.engine?`jr_engine_on`:`jr_engine_off`)),typeof i.chain==`number`&&(i.chain>0||i.event===`anchor`)&&s.push(a(`jr_chain`,B(i.chain,0,o))),typeof i.odometer==`number`&&s.push(V(i.odometer,e.distanceUnit,o));let c=typeof i.lat==`number`&&typeof i.lon==`number`?$(i.lat,i.lon,e.type===`boat`,o):``,l=this.#r?.id===i.id?this.#r:null,u=a(`jr_on`),d=a(`jr_off`),f=(i.edits||[]).map(e=>a(`jr_earlier`,G(e.ts,o),e.comment??`—`)).join(`
`);return/* @__PURE__ */ n(`div`,{className:`entry event-${i.event}`,children:[/* @__PURE__ */ n(`div`,{className:`entry-time`,children:[/* @__PURE__ */ t(`span`,{className:`entry-clock`,children:G(i.ts,o)}),/* @__PURE__ */ t(`span`,{className:`entry-sign`,"aria-hidden":`true`,children:ve[i.event]})]}),/* @__PURE__ */ n(`div`,{className:`entry-main`,children:[/* @__PURE__ */ n(`div`,{className:`entry-head`,children:[/* @__PURE__ */ t(`span`,{className:`entry-event`,children:a(_e[i.event])}),i.place?/* @__PURE__ */ t(`span`,{className:`entry-place ellipsis`,children:i.place}):null]}),c?/* @__PURE__ */ t(`div`,{className:`entry-position`,children:c}):null,s.length?/* @__PURE__ */ t(`div`,{className:`entry-facts`,children:s.join(` · `)}):null,i.values.length?/* @__PURE__ */ t(`div`,{className:`entry-values`,children:i.values.map(e=>/* @__PURE__ */ n(`span`,{className:`value`,children:[/* @__PURE__ */ t(`span`,{className:`value-name`,children:e.name}),/* @__PURE__ */ t(`span`,{className:`value-value`,children:Se(e,o,u,d)})]},e.name))}):null,l?this.#b(r,l):this.#y(i,f)]})]},i.id)}#y(e,r){let i=this.word,a=()=>{this.#r={id:e.id,text:e.comment??``,saving:!1,error:null},this.refresh()};return e.comment?/* @__PURE__ */ n(`div`,{className:`entry-comment`,children:[/* @__PURE__ */ t(`button`,{type:`button`,className:`comment-text`,title:i(`jr_edit`),onClick:a,children:e.comment}),r?/* @__PURE__ */ t(`span`,{className:`comment-edited`,title:r,children:i(`jr_edited`)}):null]}):/* @__PURE__ */ n(`div`,{className:`entry-comment`,children:[/* @__PURE__ */ t(`button`,{type:`button`,className:`comment-add`,onClick:a,children:i(`jr_add_comment`)}),r?/* @__PURE__ */ t(`span`,{className:`comment-edited`,title:r,children:i(`jr_edited`)}):null]})}#b(e,r){let i=this.word,a=()=>{this.#r=null,this.refresh()};return/* @__PURE__ */ n(`div`,{className:`editor`,children:[/* @__PURE__ */ t(`textarea`,{rows:2,autoFocus:!0,defaultValue:r.text,"aria-label":i(`jr_edit`),disabled:r.saving,onChange:e=>{r.text=e.target.value},onKeyDown:t=>{t.key===`Enter`&&(t.ctrlKey||t.metaKey)?(t.preventDefault(),this.#p(e)):t.key===`Escape`&&a()}},r.id),/* @__PURE__ */ n(`div`,{className:`draft-buttons`,children:[r.error?/* @__PURE__ */ t(`span`,{className:`bar-error ellipsis`,children:r.error}):null,/* @__PURE__ */ t(`button`,{type:`button`,className:`bar-button`,disabled:r.saving,onClick:a,children:i(`jr_cancel`)}),/* @__PURE__ */ t(`button`,{type:`button`,className:`bar-button primary`,disabled:r.saving,onClick:()=>this.#p(e),children:i(`jr_save`)})]})]})}});export{$ as formatPosition};