// ========== ① 把 app.js 顶部的两个值复制过来 ==========
const SUPABASE_URL = " https://ojtqllajdwjfmmaadcob.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Sn7m7RHLFkbM5U0nu2CqjQ_g6HegrZk";
// （如果 app.js 里是直接写在 createClient(...) 里的，把网址和长串密钥分别复制出来）
const EDITOR_EMAILS = [
  '3383781611@qq.com',
  '2193535221@qq.com'
];

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let isAdmin = false;
let visits = [];          // 全部到访记录
let pendingLoc = null;    // 定位预览中的坐标
let currentCityKey = null;// 当前打开详情的城市
let lbList = [], lbIdx = 0;
let editTarget = null;          // 正在编辑的 visit 对象
let editKeep = [];              // 保留的旧照片 URL
let editNewFiles = [];          // 新选的待上传文件
// ========== 韩国视图全局 ==========
let koreaFeature = null;      // 韩国边界要素（world-atlas 中 id="410"）
let koreaActive = false;      // 是否处于韩国视图
let koreaInited = false;      // 韩国地图是否已初始化
let koreaHover = false;       // 世界地图上鼠标是否悬停韩国（用于高亮）


// ========== 工具 ==========
const $ = id => document.getElementById(id);
const esc = s => (s||"").replace(/[&<>"']/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cityKey = v => v.country + "|" + v.city;                                  // 详情查询仍用它
//  // 分组用它
const coordKey = v => Math.round(v.lat * 20) / 20 + "," + Math.round(v.lng * 20) / 20;

// ===== 城市名规范化表（显示统一英文）=====
const CITY_EN = {
  "仁川":"Incheon", "首尔":"Seoul", "多伦多":"Toronto", "纽约":"New York",
  "亚特兰大":"Atlanta", "欧文":"Irving", "洛杉矶":"Los Angeles",
  "旧金山":"San Francisco", "横滨":"Yokohama", "神奈川":"Kanagawa",
  "巴黎":"Paris", "大阪":"Osaka", "东京":"Tokyo", "雅加达":"Jakarta",
  "巴塞罗那":"Barcelona", "新加坡":"Singapore", "芝加哥":"Chicago",
  "上海":"Shanghai", "香港":"Hong Kong", "高雄":"Kaohsiung",
  "千叶":"Chiba",  "高阳":"Goyang", "釜山":"Busan"
};

const enName = s => CITY_EN[s] || s;

// ========== 图片压缩：最大边 1600px，JPEG 质量 0.8 ==========
function compressImage(file, maxSide = 1600, quality = 0.8) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("不是图片文件"));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width: w, height: h } = img;
      if (w > maxSide || h > maxSide) {
        const ratio = Math.min(maxSide / w, maxSide / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        blob => { URL.revokeObjectURL(url); blob ? resolve(blob) : reject(new Error("压缩失败")); },
        "image/jpeg", quality
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("图片读取失败")); };
    img.src = url;
  });
}

// ========== 可拖拽旋转的 3D 线条地球（d3 正射投影）==========
let projection, geoPathGen, worldFeatures = [], ctx, canvasEl, mapSize;
let cityEls = []; // { el, lng, lat }

const CN_COUNTRY_CODE = {
  "韩国":"KR","朝鲜":"KP","日本":"JP","中国":"CN","美国":"US","英国":"GB",
  "法国":"FR","德国":"DE","泰国":"TH","新加坡":"SG","马来西亚":"MY",
  "印度尼西亚":"ID","越南":"VN","菲律宾":"PH","澳大利亚":"AU","新西兰":"NZ",
  "加拿大":"CA","墨西哥":"MX","巴西":"BR","意大利":"IT","西班牙":"ES",
  "俄罗斯":"RU","阿联酋":"AE","卡塔尔":"QA","蒙古":"MN","印度":"IN",
  "埃及":"EG","土耳其":"TR","希腊":"GR","瑞士":"CH","奥地利":"AT",
  "荷兰":"NL","比利时":"BE","葡萄牙":"PT","捷克":"CZ","匈牙利":"HU",
  "瑞典":"SE","挪威":"NO","丹麦":"DK","芬兰":"FI","冰岛":"IS",
  "爱尔兰":"IE","摩洛哥":"MA","南非":"ZA","阿根廷":"AR","智利":"CL",
  "秘鲁":"PE","柬埔寨":"KH","老挝":"LA","缅甸":"MM","尼泊尔":"NP",
  "斯里兰卡":"LK","马尔代夫":"MV","文莱":"BN","巴基斯坦":"PK"
};


function initGlobe() {
  const wrap = $("mapWrap");
  canvasEl = document.createElement("canvas");
  canvasEl.id = "globeCanvas";
  // 画布铺满 mapWrap 的父容器（即页面可视区域），不再锁成 720 小方块
  mapSize = Math.min(window.innerWidth * 0.92, 720);   // 球的基准直径仍保留，用于 scale
  canvasEl.width  = wrap.parentElement.clientWidth;
  canvasEl.height = window.innerHeight * 0.85;
  wrap.style.width  = canvasEl.width + "px";
  wrap.style.height = canvasEl.height + "px";
  wrap.appendChild(canvasEl);

  ctx = canvasEl.getContext("2d");
    // ===== 滚轮缩放 =====
  canvasEl.addEventListener("wheel", e => {
    e.preventDefault();
    if (!projection) return;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;   // 每格 ±15%
    baseScale = Math.max(150, Math.min(3000, baseScale * factor));
    projection.scale(baseScale);
    drawGlobe();
    renderCities();

  }, { passive: false });

  // ===== 统一指针交互：按下停转并拖拽，松开保持暂停 =====
  let dragging = false, lastX = 0, lastY = 0, lambda = 0, phi = 0;
  canvasEl.addEventListener("pointerdown", e => {
    dragging = true;
    isDragging = true;
    spinning = false;
    lastX = e.clientX; lastY = e.clientY;
    [lambda, phi] = projection.rotate();
    canvasEl.setPointerCapture(e.pointerId); // 拖出球体范围也继续跟踪
  });
  canvasEl.addEventListener("pointermove", e => {
    if (!dragging || !projection) return;
    const k = 150 / projection.scale();
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    lambda += dx * k;
    phi = Math.max(-89, Math.min(89, phi - dy * k));
    projection.rotate([lambda, phi]);
    drawGlobe();
    positionCities();
  });
  canvasEl.addEventListener("pointerup", () => {
    dragging = false; isDragging = false;
});

    let baseScale = mapSize / 2 - 24;   // 新增：基准 scale 存为变量
  projection = d3.geoOrthographic()
    .scale(baseScale)
    .translate([canvasEl.width / 2, canvasEl.height / 2])  // ← 用画布实际尺寸
    .rotate([-110, -25])   // 初始对准东亚
    .clipAngle(90);
  geoPathGen = d3.geoPath(projection, ctx);


  // 拖拽旋转
   window.addEventListener("resize", () => location.reload());

  // 加载真实国家边界数据
  fetch("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json")
    .then(r => r.json())
    .then(world => {
      worldFeatures = topojson.feature(world, world.objects.countries).features;
      koreaFeature = worldFeatures.find(f => String(f.id) === "410"); // ★ 新增：韩国 (ISO 410)
      $("koreaViewBtn").style.display = "inline-block";               // ★ 新增
      drawGlobe();
      positionCities();
    })
    .catch(err => console.error("地图数据加载失败", err));

  drawGlobe();
      // ===== 韩国区域点击/悬停判定（自包含，不依赖上面的拖拽逻辑）=====
    let kdStart = null; // 按下起点，用于区分点击与拖拽

    canvasEl.addEventListener("pointerdown", e => {
        kdStart = { x: e.clientX, y: e.clientY };
    });

    canvasEl.addEventListener("pointerup", e => {
        if (!kdStart) return;
        const moved = Math.hypot(e.clientX - kdStart.x, e.clientY - kdStart.y);
        kdStart = null;
        if (moved >= 6) return;                 // 拖拽旋转，不算点击
        const rect = canvasEl.getBoundingClientRect();
        const inv = projection.invert([e.clientX - rect.left, e.clientY - rect.top]);
        console.log("[韩国点击调试] invert =", inv);   // 调试用，跑通后可删
        if (inv && isFinite(inv[0]) && koreaFeature &&
            d3.geoContains(koreaFeature, inv)) {
            openKoreaView();
        }
    });

    canvasEl.addEventListener("pointermove", e => {
        if (!koreaFeature || !projection) return;
        const rect = canvasEl.getBoundingClientRect();
        const inv = projection.invert([e.clientX - rect.left, e.clientY - rect.top]);
        const over = !!(inv && isFinite(inv[0]) && d3.geoContains(koreaFeature, inv));
        if (over !== koreaHover) {
            koreaHover = over;
            canvasEl.style.cursor = over ? "pointer" : "";
            drawGlobe();
        }
    });

}

function drawGlobe() {
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  // 球体底色
  ctx.beginPath();
  geoPathGen({ type: "Sphere" });
  ctx.fillStyle = "#0e1a3acc";
  ctx.fill();
  ctx.strokeStyle = "#cdbf98aa";
  ctx.lineWidth = 1;
  ctx.stroke();
  // 经纬网（淡）
  ctx.beginPath();
  geoPathGen(d3.geoGraticule10());
  ctx.strokeStyle = "#cdbf9822";
  ctx.lineWidth = 0.6;
  ctx.stroke();
  
// ★ 韩国高亮底色（悬停时加深）
if (koreaFeature) {
    ctx.beginPath();
    geoPathGen(koreaFeature);
    ctx.fillStyle = koreaHover ? "#d9a44166" : "#d9a4412e";
    ctx.fill();
    ctx.strokeStyle = koreaHover ? "#f0c040" : "#d9a44188";
    ctx.lineWidth = koreaHover ? 1.4 : 1;
    ctx.stroke();
}
  // 国家边界（金色线条）
  if (worldFeatures.length) {
    ctx.beginPath();
    geoPathGen({ type: "FeatureCollection", features: worldFeatures });
    ctx.strokeStyle = "#cdbf98";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

// 每次旋转后重新摆放城市元素；转到背面自动隐藏
function positionCities() {
  if (!projection) return;
  const [l, p] = projection.rotate();
  const center = [-l, -p];
  const all = [...cityEls];
  const pm = document.querySelector(".preview-marker");
  if (pm && pendingLoc) all.push({ el: pm, lng: pendingLoc.lng, lat: pendingLoc.lat });
  all.forEach(x => {
    if (!x || !x.el) return;
    const visible = d3.geoDistance([x.lng, x.lat], center) < Math.PI / 2 - 0.03;
    x.el.style.display = visible ? "block" : "none";
    if (visible) {
      const pt = projection([x.lng, x.lat]);
      x.el.style.left = pt[0] + "px";
      x.el.style.top = pt[1] + "px";
    }
  });
  // 标签防重叠：太近的名称标签上下交错错开
(function avoidLabelOverlap() {
  const labels = cityEls.filter(c => c.el.classList.contains("city-name"));
  labels.sort((a, b) => a.lat - b.lat);
  labels.forEach((c, i, arr) => {
    const prev = arr[i - 1];
    if (!prev) return;
    // 同屏时（像素距离很近），交替上下偏移
    const dx = Math.abs(c.el.offsetLeft - prev.el.offsetLeft);
    const dy = Math.abs(c.el.offsetTop - prev.el.offsetTop);
    if (dx < 90 && dy < 14) {
      c.el.style.marginTop = (i % 2 === 0 ? "30px" : "-14px");
    }
  });
})();
}
// 平滑旋转到指定城市（让它到地球正中央）
function rotateTo(lng, lat) {
  const start = performance.now();
  let [l0, p0] = projection.rotate();
  let dl = -lng - l0;
  // 取最短旋转路径
  if (dl > 180) dl -= 360;
  if (dl < -180) dl += 360;
  const dp = -lat - p0;
  function anim(now) {
    const t = Math.min(1, (now - start) / 900);
    const e = d3.easeCubicInOut(t);
    projection.rotate([l0 + dl * e, p0 + dp * e]);
    drawGlobe(); positionCities();
    if (t < 1) requestAnimationFrame(anim);
  }
  requestAnimationFrame(anim);
}

let isDragging = false;
let spinning = true;   // 是否自转
let lastT = null;
d3.timer(elapsed => {
  if (isDragging || pendingLoc || !projection || !spinning) { lastT = null; return; }
  if (lastT === null) { lastT = elapsed; return; }
  const dt = elapsed - lastT;
  lastT = elapsed;
  const [l, p] = projection.rotate();
  projection.rotate([l + 0.008 * dt, p]);  // 9°/秒 ≈ 40 秒转一圈
  drawGlobe(); positionCities();
});
// 点击页面非地球区域 → 恢复自转
document.addEventListener("pointerdown", e => {
  if (!canvasEl) return;
  const t = e.target;
  // 地球本体、以及叠在地球上的交互元素（光点/照片堆/名称/菜单），都不算"非地球区域"
  if (canvasEl.contains(t)) return;
  if (t.closest(".city-dot, .photo-pile, .city-name, .city-menu, .preview-marker")) return;
  // 详情弹窗/大图/添加弹窗开着时，点击不算
  if (t.closest("#detailModal, #lightbox, #addModal, #editModal, #koreaView")) return;
  spinning = true;
});






// ========== 数据 ==========
async function loadVisits() {
  const { data, error } = await sb.from("footprints_visits")
    .select("*").order("start_date", { ascending: false });
  if (error) { console.error(error); return; }
  visits = data || [];
  renderCities();
  if (koreaActive) renderKoreaCities();
}

function renderCities() {
  const wrap = $("mapWrap");
  wrap.querySelectorAll(".city-dot,.city-name,.photo-pile").forEach(e => e.remove());
  cityEls = [];

  const groups = {};
  visits.forEach(v => (groups[coordKey(v)] ||= []).push(v));


  // 按城市分组后，再把距离很近的城市合并为可展开的簇
  const clusters = [];
  Object.values(groups).forEach(list => {
    // 缩放级别越高，合并阈值越小：小视野时合并近邻，放大后全部展开
    const th = projection ? Math.max(0.02, 800 / projection.scale()) : 2;
    const near = clusters.find(c =>
      Math.abs(c.lng - list[0].lng) < th && Math.abs(c.lat - list[0].lat) < th
    );

    if (near) near.members.push(list);
    else clusters.push({ lng: list[0].lng, lat: list[0].lat, members: [list] });
  });
  clusters.forEach(cluster => {
    cluster.id = "cl" + Math.round(cluster.lng * 100) + "_" + Math.round(cluster.lat * 100);
    const v0 = cluster.members[0][0];
    const add = (el, offset) => {
      el.style.margin = offset;
      el.dataset.cluster = cluster.id;          // ← 新增
      wrap.appendChild(el);
      cityEls.push({ el, lng: v0.lng, lat: v0.lat });
    };

    const dot = document.createElement("div");
    dot.className = "city-dot";
    dot.title = cluster.members.map(m => m[0].city).join(" / ");
    add(dot, "-6px 0 0 -6px");

    if (cluster.members.length > 1) {
      // 多城市重合：光点加 ×N 角标，点击弹出选择菜单
      const badge = document.createElement("span");
      badge.className = "pile-badge";
      badge.textContent = "×" + cluster.members.length;
      dot.appendChild(badge);
      dot.onclick = e => {
        e.stopPropagation();
        showCityMenu(e.clientX, e.clientY, cluster.members);
      };
    } else {
      // 单城市：名称标签 + 照片堆
      const m = cluster.members[0];
      const dispCity = enName(m[0].city);
      const dispCountry = m[0].country.length === 2 ? m[0].country : (CN_COUNTRY_CODE[m[0].country] || m[0].country);
      const name = document.createElement("div");
      name.className = "city-name";
      name.textContent = `${dispCity} · ${dispCountry}`;
      add(name, "16px 0 0 12px");
      name.onclick = () => rotateTo(v0.lng, v0.lat);

      const latestWithPhoto = m.find(v => v.photos && v.photos.length);
      if (latestWithPhoto) {
        const pile = document.createElement("div");
        pile.className = "photo-pile";
        const img = document.createElement("img");
        img.src = latestWithPhoto.photos[0];
        pile.appendChild(img);
        pile.onclick = () => openDetail(v0.country, v0.city);
        add(pile, "-94px 0 0 -30px");
        pile.onmouseenter = () => highlightCluster(cluster.id, true);
        pile.onmouseleave = () => highlightCluster(cluster.id, false);
      }
    }
  });


  positionCities();
}


function showCityMenu(x, y, memberLists) {
  document.querySelectorAll(".city-menu").forEach(e => e.remove());
  const menu = document.createElement("div");
  menu.className = "city-menu";
  memberLists.forEach(m => {
    const item = document.createElement("div");
    item.textContent = `${m[0].city}（${m.length}条足迹）`;
    item.onclick = () => {
      menu.remove();
      rotateTo(m[0].lng, m[0].lat);
      openDetail(m[0].country, m[0].city);
            // 转到城市后自动放大两挡，方便看清周边
      projection.scale(Math.max(projection.scale(), 800));
      drawGlobe(); positionCities();

    };
    menu.appendChild(item);
  });
  document.body.appendChild(menu);
  menu.style.left = x + "px";
  menu.style.top = y + "px";
  setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
}



// ========== 详情弹窗（时间倒序）==========
function fmtDate(d) {
  if (!d) return "";
  const [y,m,dd] = d.split("-");
  return `${y}.${m}.${dd}`;
}
function fmtRange(s, e) {
  if (!e || e === s) return fmtDate(s);
  return `${fmtDate(s)} – ${fmtDate(e)}`;
}

function openDetail(country, city) {
  currentCityKey = country + "|" + city;
  const list = visits.filter(v => cityKey(v) === currentCityKey);
  $("detailCity").textContent = `📍 ${city} · ${country}`;
  $("detailCount").textContent = `共 ${list.length} 次到访`;
  const box = $("visitList");
  box.innerHTML = "";
  list.forEach((v, i) => {
    const item = document.createElement("div");
    item.className = "visit-item";
    let html = `
      <div class="visit-date">
        ${esc(fmtRange(v.start_date, v.end_date))}
        <span class="visit-nth">第 ${list.length - i} 次</span>
      </div>`;
    if (v.photos && v.photos.length) {
      html += `<div class="visit-photos">` +
        v.photos.map((u, pi) =>
          `<img src="${esc(u)}" data-v="${visits.indexOf(v)}" data-p="${pi}">`).join("") +
        `</div>`;
    }
    if (v.note) html += `<div class="visit-note">${esc(v.note)}</div>`;
    if (isAdmin) {
      html += `<div class="visit-admin">
        <button data-act="edit" data-id="${v.id}">✎ 编辑</button>
        <button data-act="del" data-id="${v.id}">🗑 删除</button>
      </div>`;
    }
    item.innerHTML = html;
    box.appendChild(item);
  });

  // 大图查看
  box.querySelectorAll(".visit-photos img").forEach(img => {
    img.onclick = () => {
      const v = visits[+img.dataset.v];
      lbList = v.photos; lbIdx = +img.dataset.p;
      showLightbox();
    };
  });
  // 管理
  if (isAdmin) {
    $("detailAdminBar").style.display = "block";
    box.querySelectorAll(".visit-admin button").forEach(btn => {
      btn.onclick = () => {
        if (btn.dataset.act === "del") deleteVisit(btn.dataset.id);
        else editVisit(visits.find(x => x.id === btn.dataset.id));
      };
    });
  } else {
    $("detailAdminBar").style.display = "none";
  }
  $("detailModal").style.display = "flex";
  spinning = false;

}
$("detailClose").onclick = () => { $("detailModal").style.display = "none"; };
$("detailModal").onclick = e => { if (e.target === $("detailModal")) $("detailModal").style.display = "none"; };

$("editFile").onchange = e => { editNewFiles.push(...e.target.files); e.target.value = ""; };
$("editCancel").onclick = closeEdit;
$("editSave").onclick = async () => {
  const date = $("editDate").value;
  if (!date) { alert("请选择日期"); return; }
  const end = $("editEnd").value;
if (end && end < date) { alert("离开日期不能早于到达日期"); return; }

  $("editSave").disabled = true;
  try {
    // 上传新照片（照抄你添加时的压缩+上传流程）
    const newUrls = [];
    for (const f of editNewFiles) {
      const blob = await compressImage(f);
      const path = `fp_${Date.now()}_${Math.random().toString(36).slice(2,8)}.jpg`;
      const { error: upErr } = await sb.storage.from("footprint-photos")
        .upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;
      const { data: pub } = sb.storage.from("footprint-photos").getPublicUrl(path);
      newUrls.push(pub.publicUrl);
    }
    // 保存时才真正删除被移除的照片
    const removed = (editTarget.photos || []).filter(u => !editKeep.includes(u));
const { error } = await sb.from("footprints_visits").update({
  start_date: date,
  end_date: $("editEnd").value || null,
  note: $("editNote").value.trim() || null,
  photos: [...editKeep, ...newUrls]
}).eq("id", editTarget.id);

    if (error) throw error;
    // 从 storage 删除被移除的文件
    for (const u of removed) {
      const path = u.split("/footprint-photos/")[1];
      if (path) { try { await sb.storage.from("footprint-photos").remove([path]); } catch (_) {} }
    }
    $("editModal").style.display = "none";
    await loadVisits();
    openDetail(editTarget.country, editTarget.city);
  } catch (e) { alert("保存失败：" + e.message); }
  $("editSave").disabled = false;
};
$("editModalClose").onclick = () => { $("editModal").style.display = "none"; };


// ========== 大图查看器 ==========
function showLightbox() {
  spinning = false;
  $("lbImg").src = lbList[lbIdx];
  $("lbCounter").textContent = `${lbIdx + 1} / ${lbList.length}`;
  $("lightbox").style.display = "flex";
}
$("lbPrev").onclick = () => { lbIdx = (lbIdx - 1 + lbList.length) % lbList.length; showLightbox(); };
$("lbNext").onclick = () => { lbIdx = (lbIdx + 1) % lbList.length; showLightbox(); };
$("lightbox").onclick = e => {
  if (e.target === $("lightbox")) $("lightbox").style.display = "none";
};

// ========== 管理端：添加足迹 ==========
$("addFootprintBtn").onclick = () => {
  $("addModal").style.display = "flex";
  $("step1").style.display = "block";
  $("step2").style.display = "none";
  $("step3").style.display = "none";
  $("geoStatus").textContent = "";
};
$("addModalClose").onclick = () => { $("addModal").style.display = "none"; clearPreview();$("addModal").classList.remove("previewing");};
$("addModal").onclick = e => { if (e.target === $("addModal")) { $("addModal").style.display = "none"; clearPreview(); }$("addModal").classList.remove("previewing"); };

function clearPreview() {
  document.querySelectorAll(".preview-marker").forEach(e => e.remove());
  pendingLoc = null;
}

// 第1步：地理编码（Nominatim）
// 第1步：地理编码（首选 Open-Meteo 国内可直连，备用 Nominatim）
$("btnGeocode").onclick = async () => {
  const country = $("inpCountry").value.trim();
  const city = $("inpCity").value.trim();
  if (!country || !city) { $("geoStatus").textContent = "请填写国家和城市"; return; }
  $("geoStatus").textContent = "定位中……";

  let loc = null;
  // ── 服务 1：Open-Meteo（国内直连） ──
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?count=10&language=zh&format=json&name=${encodeURIComponent(city)}`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.results && data.results.length) {
      // 尝试按国家匹配（支持中文国名、英文、国家代码）
      const wantCode = CN_COUNTRY_CODE[country] || null;
      const cNorm = country.toLowerCase();
      const hit =
        (wantCode && data.results.find(r => (r.country_code || "").toUpperCase() === wantCode)) ||
        data.results.find(r => (r.country || "").toLowerCase().includes(cNorm)) ||
        data.results[0];

      loc = { lng: +hit.longitude, lat: +hit.latitude, country, city,
              resolved: `${hit.country || ""} ${hit.admin1 || ""}`.trim() };
    }
  } catch (e) { /* 静默失败，走备用 */ }

  // ── 服务 2（备用）：Nominatim ──
  if (!loc) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city + ", " + country)}`;
      const res = await fetch(url, { headers: { "Accept-Language": "zh" } });
      const data = await res.json();
      if (data.length) {
        loc = { lng: +data[0].lon, lat: +data[0].lat, country, city, resolved: data[0].display_name };
      }
    } catch (e) { /* 两个都失败 */ }
  }

  if (!loc) {
    $("geoStatus").textContent = "两个定位服务都失败了，请检查网络后重试，或告诉我，我帮你手工定位这个城市";
    return;
  }

  pendingLoc = loc;
  $("geoStatus").textContent =
    `定位成功！${loc.resolved ? "（解析为：" + loc.resolved + "）" : ""}请查看地图上的闪烁标记`;
  showPreview();
  $("step1").style.display = "none";
  $("step2").style.display = "block";
};


function showPreview() {
  document.querySelectorAll(".preview-marker").forEach(e => e.remove());
  const m = document.createElement("div");
  m.className = "preview-marker";
  $("mapWrap").appendChild(m);
  rotateTo(pendingLoc.lng, pendingLoc.lat);
  $("addModal").classList.add("previewing");
  const latStr = Math.abs(pendingLoc.lat).toFixed(2) + "°" + (pendingLoc.lat >= 0 ? "N" : "S");
  const lngStr = Math.abs(pendingLoc.lng).toFixed(2) + "°" + (pendingLoc.lng >= 0 ? "E" : "W");
  $("geoPreviewInfo").textContent =
    "解析为：" + (pendingLoc.resolved || "未知") + "　坐标：" + latStr + ", " + lngStr;

}



$("btnLocOk").onclick = () => {
  $("step2").style.display = "none";
  $("step3").style.display = "block";
  $("addModal").classList.remove("previewing");
};

$("btnLocRetry").onclick = () => {
  clearPreview();
  $("step2").style.display = "none";
  $("step1").style.display = "block";
  $("geoStatus").textContent = "";
  $("addModal").classList.remove("previewing");
};

// 第3步：上传照片 + 保存
$("btnSaveVisit").onclick = async () => {
  if (!pendingLoc) return;
  const start = $("inpStart").value;
  if (!start) { $("saveStatus").textContent = "请填写到达日期"; return; }
  $("btnSaveVisit").disabled = true;
  $("saveStatus").textContent = "上传照片中……";
  try {
    const files = $("inpPhotos").files;
    const urls = [];
    for (const f of files) {
      $("saveStatus").textContent = `压缩并上传中……（${urls.length + 1}/${files.length}）`;
      const blob = await compressImage(f);          // ★ 先本地压缩
      const path = `fp_${Date.now()}_${Math.random().toString(36).slice(2,8)}.jpg`;
      const { error: upErr } = await sb.storage.from("footprint-photos")
        .upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;
      const { data: pub } = sb.storage.from("footprint-photos").getPublicUrl(path);
      urls.push(pub.publicUrl);
    }

    const { user } = (await sb.auth.getUser()).data;
    const { error } = await sb.from("footprints_visits").insert({
      country: pendingLoc.country,
      city: pendingLoc.city,
      lng: pendingLoc.lng,
      lat: pendingLoc.lat,
      start_date: start,
      end_date: $("inpEnd").value || null,
      photos: urls,
      note: $("inpNote").value.trim() || null,
      created_by: user.id
    });
    if (error) throw error;
    $("addModal").style.display = "none";
    clearPreview();
    ["inpCountry","inpCity","inpStart","inpEnd","inpNote"].forEach(id => $(id).value = "");
    $("inpPhotos").value = "";
    await loadVisits();
  } catch (e) {
    $("saveStatus").textContent = "保存失败：" + e.message;
  }
  $("btnSaveVisit").disabled = false;
};

// 删除到访
async function deleteVisit(id) {
  const v = visits.find(x => x.id === id);   // 变量名如不同请换
  const n = v ? (v.photos || []).length : 0;
  if (!confirm(`将删除「${v ? v.country + " · " + v.city : ""}」${v ? v.start_date : ""} 的这条到访记录${n ? `及其 ${n} 张照片` : ""}，不可恢复。确定删除？`)) return;
  await sb.from("footprints_visits").delete().eq("id", id);
 await loadVisits();
closeEdit();

}


// 编辑到访（简化版：弹 prompt 逐项修改文字；日期/照片暂不支持编辑，后续可增强）

function editVisit(v) {
  editTarget = v;
  editKeep = [...(v.photos || [])];
  editNewFiles = [];
  $("editDate").value = v.start_date || "";
  $("editEnd").value = v.end_date || "";
  $("editNote").value = v.note || "";
  renderEditPhotos();
  $("detailModal").style.display = "none";
  $("editModal").style.display = "flex";
  spinning = false;
}

function renderEditPhotos() {
  const box = $("editPhotos");
  box.innerHTML = "";
  editKeep.forEach((url, i) => {
    const d = document.createElement("div");
    d.className = "ep";
    d.innerHTML = `<img src="${esc(url)}" alt=""><button class="rm" title="移除">✕</button>`;
    d.querySelector(".rm").onclick = () => { editKeep.splice(i, 1); renderEditPhotos(); };
    box.appendChild(d);
  });
}

function closeEdit() {
  $("editModal").style.display = "none";
  if (editTarget) openDetail(editTarget.country, editTarget.city);
}

// "在此城市添加一次到访"
$("btnAddVisitHere").onclick = () => {
  if (koreaActive) exitKoreaView(); 
  const [country, city] = currentCityKey.split("|");
  const v = visits.find(x => cityKey(x) === currentCityKey);
  $("addModal").style.display = "flex";
  $("step1").style.display = "none";
  $("step2").style.display = "none";
  $("step3").style.display = "block";
  $("inpCountry").value = country;
  $("inpCity").value = city;
  pendingLoc = { lng: v.lng, lat: v.lat, country, city };
  $("detailModal").style.display = "none";
};


// ========== 权限 ==========
async function checkAdmin() {
  const { data } = await sb.auth.getUser();
  if (data && data.user && EDITOR_EMAILS.includes(data.user.email)) {
    isAdmin = true;
    $("fpUserRole").textContent = "管理员模式";
    $("addFootprintBtn").style.display = "block";
  } else {
    $("fpUserRole").textContent = "访客模式 · 足迹只读";
  }
}
function highlightCluster(id, on) {
  document.querySelectorAll(`[data-cluster="${id}"]`).forEach(el => {
    el.classList.toggle("hl", on);
  });
}

// ==========================================================
// 韩国详细视图（B3：同页平面地图，d3.geoMercator + fitExtent）
// ==========================================================
const isKoreaVisit = v =>
    v.country === "韩国" ||
    (v.country || "").toUpperCase() === "KR" ||
    CN_COUNTRY_CODE[v.country] === "KR";

let kProj, kPathGen, kCtx, kCanvas, kW, kH;
let kCityEls = [];
let kTransform = { k: 1, x: 0, y: 0 };

$("koreaViewBtn").onclick = () => openKoreaView();
$("koreaBackBtn").onclick = () => exitKoreaView();

function openKoreaView() {
    if (!koreaFeature) return;               // 边界数据没加载完就先忽略
    koreaActive = true;
    spinning = false;                        // 覆盖层下地球暂停，省性能
    $("koreaView").style.display = "flex";
    if (!koreaInited) { initKoreaMap(); koreaInited = true; }
    renderKoreaCities();
}

function exitKoreaView() {
    koreaActive = false;
    $("koreaView").style.display = "none";
    spinning = true;                         // 回到世界地图恢复自转
}

function initKoreaMap() {
    const wrap = $("koreaMapWrap");
    kCanvas = document.createElement("canvas");
    kCanvas.id = "koreaCanvas";
    kW = wrap.clientWidth;
    kH = wrap.clientHeight;
    kCanvas.width = kW; kCanvas.height = kH;
    wrap.appendChild(kCanvas);
    kCtx = kCanvas.getContext("2d");

    // 墨卡托投影，自动让韩国边界铺满画布（四周留 40px）
    kProj = d3.geoMercator().fitExtent([[40, 40], [kW - 40, kH - 40]], koreaFeature);
    kPathGen = d3.geoPath(kProj, kCtx);

    // 滚轮缩放（以鼠标位置为中心），与地球逻辑手感一致
    kCanvas.addEventListener("wheel", e => {
        e.preventDefault();
        const rect = kCanvas.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        const k2 = Math.max(1, Math.min(12, kTransform.k * factor));
        kTransform.x = mx - (mx - kTransform.x) * (k2 / kTransform.k);
        kTransform.y = my - (my - kTransform.y) * (k2 / kTransform.k);
        kTransform.k = k2;
        drawKorea(); positionKoreaCities();
    }, { passive: false });

    // 拖拽平移
    let drag = false, lx = 0, ly = 0;
    kCanvas.addEventListener("pointerdown", e => {
        drag = true; lx = e.clientX; ly = e.clientY;
        kCanvas.setPointerCapture(e.pointerId);
    });
    kCanvas.addEventListener("pointermove", e => {
        if (!drag) return;
        kTransform.x += e.clientX - lx;
        kTransform.y += e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        drawKorea(); positionKoreaCities();
    });
    kCanvas.addEventListener("pointerup", () => drag = false);

    drawKorea();
}

function drawKorea() {
    const { k, x, y } = kTransform;
    kCtx.setTransform(1, 0, 0, 1, 0, 0);
    kCtx.clearRect(0, 0, kW, kH);
    kCtx.fillStyle = "#0e1a3a99";            // 海域底色
    kCtx.fillRect(0, 0, kW, kH);

    kCtx.setTransform(k, 0, 0, k, x, y);
    // 经纬网（淡）
    kCtx.beginPath();
    kPathGen(d3.geoGraticule10());
    kCtx.strokeStyle = "#cdbf9818";
    kCtx.lineWidth = 0.6 / k;
    kCtx.stroke();
    // 韩国本土 + 济州岛等（金底）
    kCtx.beginPath();
    kPathGen(koreaFeature);
    kCtx.fillStyle = "#1c2c52";
    kCtx.fill();
    kCtx.strokeStyle = "#d9a441";
    kCtx.lineWidth = 1.4 / k;
    kCtx.stroke();
}

function renderKoreaCities() {
    const wrap = $("koreaMapWrap");
    wrap.querySelectorAll(".city-dot,.city-name,.photo-pile").forEach(e => e.remove());
    kCityEls = [];
    if (!kProj) return;

    // 宽松匹配：只留韩国记录；按 country|city 分组（同城合并为一个光点）
    const groups = {};
    visits.filter(isKoreaVisit).forEach(v => (groups[cityKey(v)] ||= []).push(v));

    Object.values(groups).forEach(m => {
        const v0 = m[0];
        const id = "kr" + Math.round(v0.lng * 100) + "_" + Math.round(v0.lat * 100);
        const add = (el, offset) => {
            el.style.margin = offset;
            el.dataset.cluster = id;
            wrap.appendChild(el);
            kCityEls.push({ el, lng: v0.lng, lat: v0.lat });
        };

        const dot = document.createElement("div");
        dot.className = "city-dot";
        dot.title = m.map(v => fmtRange(v.start_date, v.end_date)).join("\n");
        add(dot, "-6px 0 0 -6px");

        // 同城多次到访 → ×N 角标
        if (m.length > 1) {
            const badge = document.createElement("span");
            badge.className = "pile-badge";
            badge.textContent = "×" + m.length;
            dot.appendChild(badge);
        }
        // 点击光点 → 与世界地图完全一致的城市详情
        dot.onclick = e => { e.stopPropagation(); openDetail(v0.country, v0.city); };

        // 名称标签（与世界地图同款显示：英文城市 · 国家码）
        const dispCity = enName(v0.city);
        const dispCountry = v0.country.length === 2 ? v0.country
            : (CN_COUNTRY_CODE[v0.country] || v0.country);
        const name = document.createElement("div");
        name.className = "city-name";
        name.textContent = `${dispCity} · ${dispCountry}`;
        add(name, "16px 0 0 12px");

        // 照片贴纸（最新一条有照片的到访）
        const latestWithPhoto = m.find(v => v.photos && v.photos.length);
        if (latestWithPhoto) {
            const pile = document.createElement("div");
            pile.className = "photo-pile";
            const img = document.createElement("img");
            img.src = latestWithPhoto.photos[0];
            pile.appendChild(img);
            pile.onclick = () => openDetail(v0.country, v0.city);
            add(pile, "-94px 0 0 -30px");
            pile.onmouseenter = () => highlightCluster(id, true);
            pile.onmouseleave = () => highlightCluster(id, false);
        }
    });
    positionKoreaCities();
}

function positionKoreaCities() {
    if (!kProj) return;
    const { k, x, y } = kTransform;
    kCityEls.forEach(c => {
        const p = kProj([c.lng, c.lat]);
        const px = p[0] * k + x, py = p[1] * k + y;
        const visible = px > -100 && px < kW + 100 && py > -100 && py < kH + 100;
        c.el.style.display = visible ? "block" : "none";
        if (visible) { c.el.style.left = px + "px"; c.el.style.top = py + "px"; }
    });

    // 名称标签防重叠：同屏且贴近时上下交错（与世界地图同款策略）
    (function avoidLabelOverlap() {
        const labels = kCityEls.filter(c => c.el.classList.contains("city-name"))
                               .filter(c => c.el.style.display !== "none");
        labels.sort((a, b) => a.lat - b.lat);
        labels.forEach((c, i, arr) => {
            const prev = arr[i - 1];
            if (!prev) return;
            const dx = Math.abs(c.el.offsetLeft - prev.el.offsetLeft);
            const dy = Math.abs(c.el.offsetTop - prev.el.offsetTop);
            if (dx < 90 && dy < 14) c.el.style.marginTop = (i % 2 === 0 ? "30px" : "-14px");
        });
    })();
}


// ========== 启动 ==========
initGlobe();
checkAdmin().then(loadVisits);
