import { supabase } from "./supabase.js";
import { loadAuth, bindLogout } from "./auth.js";

// ========================================
// 01｜登入及權限
// ========================================

const user = await loadAuth();

if (!user) {
    throw new Error("未登入");
}

bindLogout();

// ========================================
// 02｜共用顯示工具
// ========================================

function pvEscape(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function pvPrice(rows) {
    const prices = rows.map(v => Number(v.price || 0));
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);

    return "NT$ " + lo.toLocaleString("zh-TW") +
        (hi !== lo ? "–" + hi.toLocaleString("zh-TW") : "");
}

function sourceStatusLabel(value) {
    const labels = {
        in_stock: "官方有貨",
        preorder: "官方預購中",
        sold_out: "官方已售完",
        unknown: "官方待確認"
    };

    return labels[value] || labels.unknown;
}

function sourceStatusBadge(value) {
    const allowed = [
        "in_stock",
        "preorder",
        "sold_out",
        "unknown"
    ];

    const status = allowed.includes(value)
        ? value
        : "unknown";

    return `
        <span class="pv-source-status source-${status}">
            ${sourceStatusLabel(status)}
        </span>
    `;
}

function safeSourceUrl(value) {
    try {
        const url = new URL(value);

        return ["http:", "https:"].includes(url.protocol)
            ? url.href
            : "";
    } catch {
        return "";
    }
}

// ========================================
// 03｜全域狀態
// ========================================

// 商品管理
let variants = [];
let editingId = null;
// 結單設定的原始資料快照
let deadlineEditProduct = null;
let expandedProducts = new Set();

let isSavingProduct = false;
let isLoadingProductImages = false;
let productLoadVersion = 0;

// 官方商城管理
let shops = [];
let managementMode = "general";
let currentShopId = null;
let isSavingShop = false;
// 官方商城批次管理

let selectedShopProductIds = new Set();
let visibleShopProducts = [];
let isBatchUpdating = false;
let isShopListLoading = false;

// 商品圖片管理
let productImages = [];
let deletedImageIds = [];

// ========================================
// 04｜規格排序及圖片路徑工具
// ========================================

const sizeOrder = {
    "XXS Size": 1,
    "XS Size": 2,
    "S Size": 3,
    "M Size": 4,
    "L Size": 5,
    "XL Size": 6,
    "XXL Size": 7,
    "2XL Size": 7,
    "3XL Size": 8
};

function sortVariants(list) {
    return [...list].sort((a, b) => {
        const aGroup = String(a.group_name || "").trim();
        const bGroup = String(b.group_name || "").trim();

        const groupCompare = aGroup.localeCompare(
            bGroup,
            "zh-Hant",
            {
                numeric: true,
                sensitivity: "base"
            }
        );

        if (groupCompare !== 0) {
            return groupCompare;
        }

        const aName = String(a.name || "").trim();
        const bName = String(b.name || "").trim();

        const aOrder = sizeOrder[aName] ?? 999;
        const bOrder = sizeOrder[bName] ?? 999;

        if (aOrder !== bOrder) {
            return aOrder - bOrder;
        }

        return aName.localeCompare(
            bName,
            "zh-Hant",
            {
                numeric: true,
                sensitivity: "base"
            }
        );
    });
}

function numberToChinese(num) {
    const map = [
        "一", "二", "三", "四", "五",
        "六", "七", "八", "九", "十"
    ];

    return map[num - 1] || String(num);
}

function getStoragePathFromPublicUrl(url) {
    const str = String(url || "");

    const marker =
        "/storage/v1/object/public/product-images/";

    const index = str.indexOf(marker);

    if (index === -1) {
        return null;
    }

    return decodeURIComponent(
        str.slice(index + marker.length)
    );
}

// 清理不再使用的 Storage 圖片

async function cleanupUnusedImages(imageUrls) {
    const urls = [
        ...new Set(imageUrls.filter(Boolean))
    ];

    const failed = [];

    console.log(
        "待清理 Storage 圖片數量：",
        urls.length
    );

    for (const url of urls) {
        try {
            const path =
                getStoragePathFromPublicUrl(url);

            if (!path) {
                console.warn(
                    "無法取得 Storage 路徑：",
                    url
                );

                continue;
            }

            // 確認圖片是否仍被其他商品使用
            const {
                data,
                error: checkError
            } = await supabase
                .from("product_images")
                .select("id")
                .eq("image_url", url)
                .limit(1);

            if (checkError) {
                throw checkError;
            }

            if (data && data.length > 0) {
                console.log(
                    "圖片仍被其他商品使用，保留：",
                    path
                );

                continue;
            }

            // 刪除 Storage 檔案
            const {
                error: storageError
            } = await supabase.storage
                .from("product-images")
                .remove([path]);

            if (storageError) {
                throw storageError;
            }

            console.log(
                "已清理 Storage 圖片：",
                path
            );

        } catch (error) {
            console.warn(
                "Storage 圖片清理失敗：",
                url,
                error
            );

            failed.push(url);
        }
    }

    return failed;
}

// ========================================
// 05｜商品表單及訂金控制
// ========================================

function setFormMode(isEdit) {
    const title =
        document.getElementById("formTitle");

    const submitBtn =
        document.getElementById("submitBtn");

    const cancelBtn =
        document.getElementById("cancelEditBtn");

    if (title) {
        title.textContent = isEdit
            ? "🛍 編輯商品"
            : "🛍 新增商品";
    }

    if (submitBtn) {
        submitBtn.textContent = isEdit
            ? "更新商品"
            : "送出商品";
    }

    if (cancelBtn) {
        cancelBtn.style.display = isEdit
            ? "inline-block"
            : "none";
    }
}

function toggleProductForm(forceOpen = null) {
    const wrap =
        document.getElementById("productFormWrap");

    const btn =
        document.getElementById("toggleProductFormBtn");

    if (!wrap) return;

    const shouldOpen = forceOpen === null
        ? wrap.classList.contains("form-collapsed")
        : forceOpen;

    wrap.classList.toggle(
        "form-collapsed",
        !shouldOpen
    );

    wrap.classList.toggle(
        "form-expanded",
        shouldOpen
    );

    if (btn) {
        btn.textContent = shouldOpen
            ? "－收起商品表單"
            : "＋新增商品";
    }
}

function keepProductFormOpen() {
    const wrap =
        document.getElementById("productFormWrap");

    const btn =
        document.getElementById("toggleProductFormBtn");

    if (!wrap) return;

    wrap.classList.remove("form-collapsed");
    wrap.classList.add("form-expanded");

    if (btn) {
        btn.textContent = "－收起商品表單";
    }
}

window.cancelEdit = function () {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    resetForm();
};

window.toggleProductForm = toggleProductForm;

window.toggleDepositFields = function () {
    const preorderType =
        document.getElementById("preorder_type")?.value;

    const depositBlock =
        document.getElementById("depositBlock");

    if (!depositBlock) return;

    if (preorderType === "limited") {
        depositBlock.style.display = "block";

    } else {
        depositBlock.style.display = "none";

        document.getElementById(
            "deposit_required"
        ).value = "false";

        document.getElementById(
            "deposit_amount"
        ).value = 0;

        toggleDepositAmount();
    }
};

window.toggleDepositAmount = function () {
    const depositRequired =
        document.getElementById(
            "deposit_required"
        )?.value === "true";

    const wrap =
        document.getElementById("depositAmountWrap");

    if (!wrap) return;

    wrap.style.display =
        depositRequired ? "block" : "none";

    const amount =
        document.getElementById("deposit_amount");

    if (!depositRequired) {
        amount.value = 0;

    } else if (
        amount.value === "" ||
        amount.value === null
    ) {
        amount.value = 500;
    }
};

// ========================================
// 06｜商城清單及設定
// ========================================

async function loadShops() {
    const { data, error } = await supabase
        .from("shops")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

    if (error) {
        console.error("商城讀取失敗：", error);
        alert("商城讀取失敗：" + error.message);
        return false;
    }

    shops = data || [];

    renderShopOptions();
    renderShopList();
    renderShopSettings();

    return true;
}

// 商品歸屬選單

function renderShopOptions(selectedId = null) {
    const select =
        document.getElementById("shop_id");

    if (!select) return;

    const current = selectedId ?? select.value;

    select.replaceChildren(
        new Option("一般商品", "")
    );

    shops.forEach(shop => {
        select.add(
            new Option(shop.name, shop.id)
        );
    });

    select.value = current || "";
}

// 商城選擇卡片

function renderShopList() {
    const container =
        document.getElementById("shopList");

    if (!container) return;

    if (!shops.length) {
        container.innerHTML = `
            <div class="helper-text">
                尚未建立任何商城
            </div>
        `;

        return;
    }

    container.innerHTML = shops.map(shop => `
        <div class="pv-shop-card"
             data-shop-id="${pvEscape(shop.id)}"
             role="button"
             tabindex="0">

            <div class="pv-shop-cover">
                ${shop.cover_image_url
                    ? `<img
                        src="${pvEscape(shop.cover_image_url)}"
                        alt="商城封面">`
                    : pvEscape(shop.name)
                }
            </div>

            <div class="pv-shop-info">

                <h3>${pvEscape(shop.name)}</h3>

                <p>${pvEscape(shop.description || "")}</p>

                <span class="${shop.is_active
                    ? "pv-active"
                    : "pv-inactive"}">

                    ${shop.is_active
                        ? "已公開"
                        : "尚未公開"}

                </span>
            </div>

            <span class="pv-shop-arrow">›</span>
        </div>
    `).join("");

    container.querySelectorAll(".pv-shop-card")
        .forEach(card => {

            card.addEventListener("click", () => {
                openShop(card.dataset.shopId);
            });

            card.addEventListener("keydown", e => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openShop(card.dataset.shopId);
                }
            });
        });
}

// 商城設定列表

function renderShopSettings() {
    const container =
        document.getElementById("shopSettingsList");

    if (!container) return;

    if (!shops.length) {
        container.innerHTML = `
            <div class="helper-text">
                尚未建立任何商城
            </div>
        `;

        return;
    }

    container.innerHTML = shops.map(shop => `
        <div class="pv-shop-setting-row">

            <div class="pv-shop-cover">
                ${shop.cover_image_url
                    ? `<img
                        src="${pvEscape(shop.cover_image_url)}"
                        alt="商城封面">`
                    : pvEscape(shop.name)
                }
            </div>

            <div class="pv-shop-info">

                <h3>${pvEscape(shop.name)}</h3>

                <p>${pvEscape(shop.official_url || "")}</p>

                <span class="${shop.is_active
                    ? "pv-active"
                    : "pv-inactive"}">

                    ${shop.is_active
                        ? "已公開"
                        : "尚未公開"}

                </span>
            </div>

            <div>
                <div class="small-muted">提前結單</div>
                <strong>${shop.preorder_buffer_days} 天</strong>
            </div>

            <div>
                <div class="small-muted">預設接單庫存</div>
                <strong>${shop.default_stock}</strong>
            </div>

            <div class="pv-shop-setting-actions">
                <button
                    type="button"
                    onclick="editShop('${shop.id}')">
                    編輯設定
                </button>

                <button type="button"
        onclick="previewShop('${shop.id}')">

  預覽商城

</button>
            </div>

        </div>
    `).join("");
}

// 新增／編輯商城

window.editShop = function (id = null) {
    if (isSavingShop) return;

    const shop = id
        ? shops.find(s => s.id === id)
        : null;

    if (id && !shop) return;

    const settings = shop?.default_settings || {};

    const oldDialog =
        document.getElementById("shopEditDialog");

    if (oldDialog) oldDialog.remove();

    const dialog = document.createElement("dialog");

    dialog.id = "shopEditDialog";
    dialog.className = "pv-shop-dialog";

    dialog.innerHTML = `
        <h3>
            ${shop ? "編輯商城" : "＋新增商城"}
        </h3>

        <form id="shopEditForm">

            <div class="form-section">

                <div class="form-section-title">
                    基本資料
                </div>

                <div class="form-grid-2">

                    <div class="field">
                        <label>商城名稱</label>

                        <input id="editShopName"
                            value="${pvEscape(shop?.name || "")}"
                            placeholder="例如：GMMTV"
                            required>
                    </div>

                    <div class="field">
                        <label>商城識別名稱</label>

                        <input id="editShopSlug"
                            value="${pvEscape(shop?.slug || "")}"
                            placeholder="例如：gmmtv"
                            pattern="[a-z0-9-]+"
                            required
                            ${shop ? "readonly" : ""}>

                        <div class="helper-text">
                            使用小寫英文、數字或連字號，
                            建立後不可修改。
                        </div>
                    </div>

                    <div class="field full">
                        <label>官方商城網址</label>

                        <input id="editShopUrl"
                            type="url"
                            value="${pvEscape(shop?.official_url || "")}"
                            placeholder="https://">
                    </div>

                    <div class="field full">
                        <label>商城介紹</label>

                        <textarea id="editShopDescription"
                        >${pvEscape(shop?.description || "")}</textarea>
                    </div>

                    <div class="field">
                        <label>公開狀態</label>

                        <select id="editShopActive">

                            <option value="false"
                                ${!shop?.is_active ? "selected" : ""}>
                                尚未公開
                            </option>

                            <option value="true"
                                ${shop?.is_active ? "selected" : ""}>
                                公開商城
                            </option>

                        </select>
                    </div>

                    <div class="field">
                        <label>顯示順序</label>

                        <input id="editShopSort"
                            type="number"
                            min="1"
                            step="1"
                            value="${shop?.sort_order ?? 9999}"
                            required>
                    </div>

                </div>
            </div>

            <div class="form-section">

                <div class="form-section-title">
                    商城封面
                </div>

                <img
                    id="shopCoverPreview"
                    class="pv-shop-cover-preview"
                    src="${pvEscape(shop?.cover_image_url || "")}"
                    ${shop?.cover_image_url ? "" : "hidden"}>

                <input
                    type="file"
                    id="editShopCover"
                    accept="image/jpeg,image/png,image/webp">

                <div class="helper-text">
                    建議使用正方形圖片。
                    未選擇新圖片時保留原本封面。
                </div>

            </div>

            <div class="form-section">

                <div class="form-section-title">
                    商城預設販售設定
                </div>

                <div class="form-grid-2">

                    <div class="field">
                        <label>提前結單天數</label>

                        <input id="editShopBuffer"
                            type="number"
                            min="0"
                            step="1"
                            value="${shop?.preorder_buffer_days ?? 2}"
                            required>
                    </div>

                    <div class="field">
                        <label>預設規格接單庫存</label>

                        <input id="editShopStock"
                            type="number"
                            min="0"
                            step="1"
                            value="${shop?.default_stock ?? 10}"
                            required>
                    </div>

                    <div class="field">
                        <label>預設預購類型</label>

                        <select id="editShopPreorderType">
                            <option value="normal">
                                一般預購
                            </option>

                            <option value="limited">
                                限量預購
                            </option>
                        </select>
                    </div>

                    <div class="field">
                        <label>付款方式</label>

                        <select id="editShopPayment">

                            <option value="銀行轉帳／LINE PAY轉帳">
                                銀行轉帳／LINE PAY轉帳
                            </option>

                            <option value="銀行轉帳">
                                銀行轉帳
                            </option>

                            <option value="LINE PAY轉帳">
                                LINE PAY轉帳
                            </option>

                        </select>
                    </div>

                    <div class="field">
                        <label>運送方式</label>

                        <select id="editShopShipping">

                            <option value="賣貨便／交貨便">
                                賣貨便／交貨便
                            </option>

                            <option value="賣貨便">賣貨便</option>
                            <option value="交貨便">交貨便</option>
                            <option value="郵寄">郵寄</option>
                            <option value="黑貓">黑貓</option>
                            <option value="其他">其他</option>

                        </select>
                    </div>

                    <div class="field">
                        <label>二補設定</label>

                        <select id="editShopSecondPayment">
                            <option value="none">不用二補</option>
                            <option value="possible">可能需二補</option>
                            <option value="required">需二補</option>
                        </select>
                    </div>

                    <div class="field">
                        <label>是否需要訂金</label>

                        <select id="editShopDepositRequired">
                            <option value="false">否</option>
                            <option value="true">是</option>
                        </select>
                    </div>

                    <div class="field">
                        <label>預設訂金金額</label>

                        <input id="editShopDepositAmount"
                            type="number"
                            min="0"
                            step="1"
                            value="${Number(settings.deposit_amount || 0)}">
                    </div>

                    <div class="field full">
                        <label>共用商品描述</label>

                        <textarea id="editShopCommonDescription"
                        >${pvEscape(settings.description || "")}</textarea>

                        <div class="helper-text">
                            未來與每款商品的個別描述合併。
                        </div>
                    </div>

                    <div class="field full">
                        <label>共用預購說明</label>

                        <textarea id="editShopPreorderNote"
                        >${pvEscape(settings.preorder_note || "")}</textarea>
                    </div>

                </div>
            </div>

            <div class="form-actions">

                <button
                    type="button"
                    id="cancelShopEditBtn">
                    取消
                </button>

                <button
                    type="submit"
                    class="btn-primary"
                    id="saveShopBtn">
                    儲存商城
                </button>

            </div>

        </form>
    `;

    document.body.appendChild(dialog);

    const get = id => document.getElementById(id);

    get("editShopPreorderType").value =
        settings.preorder_type || "normal";

    get("editShopPayment").value =
        settings.payment_method ||
        "銀行轉帳／LINE PAY轉帳";

    get("editShopShipping").value =
        settings.shipping_method ||
        "賣貨便／交貨便";

    get("editShopSecondPayment").value =
        settings.second_payment_rule || "none";

    get("editShopDepositRequired").value =
        String(settings.deposit_required === true);

    // 訂金設定

    function updateShopDeposit() {
        const limited =
            get("editShopPreorderType").value === "limited";

        const required =
            get("editShopDepositRequired");

        required.disabled = !limited;

        if (!limited) {
            required.value = "false";
        }

        const enabled =
            limited && required.value === "true";

        get("editShopDepositAmount").disabled = !enabled;

        if (!enabled) {
            get("editShopDepositAmount").value = 0;
        }
    }

    get("editShopPreorderType")
        .addEventListener("change", updateShopDeposit);

    get("editShopDepositRequired")
        .addEventListener("change", updateShopDeposit);

    updateShopDeposit();

    // 商城封面預覽

    let previewUrl = null;

    get("editShopCover")
        .addEventListener("change", e => {

            if (previewUrl) {
                URL.revokeObjectURL(previewUrl);
                previewUrl = null;
            }

            const file = e.target.files[0];
            const preview = get("shopCoverPreview");

            if (!file) {
                preview.src = shop?.cover_image_url || "";
                preview.hidden = !shop?.cover_image_url;
                return;
            }

            previewUrl = URL.createObjectURL(file);

            preview.src = previewUrl;
            preview.hidden = false;
        });

    // 關閉視窗

    get("cancelShopEditBtn").onclick = () => {
        if (!isSavingShop) {
            dialog.close();
        }
    };

    dialog.addEventListener("cancel", e => {
        if (isSavingShop) {
            e.preventDefault();
        }
    });

    dialog.addEventListener("close", () => {
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
        }

        dialog.remove();
    });

    // 儲存商城

    get("shopEditForm")
        .addEventListener("submit", async e => {
            e.preventDefault();
            await saveShop(shop, dialog);
        });

    dialog.showModal();
};

// 儲存商城設定

async function saveShop(shop, dialog) {
    if (isSavingShop) return;

    const get = id => document.getElementById(id);

    const name = get("editShopName").value.trim();
    const slug = get("editShopSlug").value.trim();

    const officialUrl =
        get("editShopUrl").value.trim();

    const sortOrder =
        Number(get("editShopSort").value);

    const bufferDays =
        Number(get("editShopBuffer").value);

    const defaultStock =
        Number(get("editShopStock").value);

    if (!name || !/^[a-z0-9-]+$/.test(slug)) {
        alert("請確認商城名稱及識別名稱");
        return;
    }

    if (officialUrl && !/^https?:\/\//i.test(officialUrl)) {
        alert("官方網址必須以 HTTP 或 HTTPS 開頭");
        return;
    }

    if (
        !Number.isSafeInteger(sortOrder) ||
        sortOrder < 1 ||
        !Number.isSafeInteger(bufferDays) ||
        bufferDays < 0 ||
        !Number.isSafeInteger(defaultStock) ||
        defaultStock < 0
    ) {
        alert("請確認顯示順序、提前結單天數及庫存");
        return;
    }

    const file = get("editShopCover").files[0];

    if (file) {
        const allowed = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (!allowed.includes(file.type)) {
            alert("封面僅支援 JPG、PNG 或 WEBP");
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            alert("商城封面不得超過 5MB");
            return;
        }
    }

    const saveBtn = get("saveShopBtn");
    const cancelBtn = get("cancelShopEditBtn");

    const oldCover = shop?.cover_image_url || null;

    let uploadedPath = null;
    let saved = false;

    isSavingShop = true;

    saveBtn.disabled = true;
    cancelBtn.disabled = true;
    saveBtn.textContent = "儲存中...";

    try {
        let coverUrl = oldCover;

        // 上傳商城封面

        if (file) {
            const ext = ({
                "image/jpeg": "jpg",
                "image/png": "png",
                "image/webp": "webp"
            })[file.type];

            const path =
                `shops/${slug}/${crypto.randomUUID()}.${ext}`;

            const { error } = await supabase.storage
                .from("product-images")
                .upload(path, file, {
                    upsert: false
                });

            if (error) throw error;

            uploadedPath = path;

            const { data } = supabase.storage
                .from("product-images")
                .getPublicUrl(path);

            coverUrl = data.publicUrl;
        }

        // 整理商城預設設定

        const preorderType =
            get("editShopPreorderType").value;

        const depositRequired =
            preorderType === "limited" &&
            get("editShopDepositRequired").value === "true";

        const payload = {
            name,
            slug,

            official_url: officialUrl || null,

            description:
                get("editShopDescription").value.trim(),

            cover_image_url: coverUrl,

            is_active:
                get("editShopActive").value === "true",

            sort_order: sortOrder,

            preorder_buffer_days: bufferDays,

            default_stock: defaultStock,

            default_settings: {
                ...(shop?.default_settings || {}),

                publish_mode: "individual",

                preorder_type: preorderType,

                payment_method:
                    get("editShopPayment").value,

                shipping_method:
                    get("editShopShipping").value,

                second_payment_rule:
                    get("editShopSecondPayment").value,

                deposit_required: depositRequired,

                deposit_amount: depositRequired
                    ? Number(get("editShopDepositAmount").value || 0)
                    : 0,

                description:
                    get("editShopCommonDescription").value.trim(),

                preorder_note:
                    get("editShopPreorderNote").value.trim(),

                event_registration_enabled: false
            },

            updated_at: new Date().toISOString()
        };

        // 新增或更新商城

        const result = shop
            ? await supabase
                .from("shops")
                .update(payload)
                .eq("id", shop.id)
                .select("id")
                .single()

            : await supabase
                .from("shops")
                .insert(payload)
                .select("id")
                .single();

        if (result.error) {
            throw result.error;
        }

        saved = true;

        const refreshed = await loadShops();

        dialog.close();

        alert(
            refreshed
                ? "商城儲存成功 🎉"
                : "商城已儲存，請重新整理網頁"
        );

    } catch (error) {
        console.error("商城儲存失敗：", error);

        // 避免網路異常時誤刪已被引用的圖片
        if (uploadedPath && !saved) {
            console.warn(
                "請確認是否有未使用的商城圖片：",
                uploadedPath
            );
        }

        alert("商城儲存失敗：" + error.message);

    } finally {
        isSavingShop = false;

        saveBtn.disabled = false;
        cancelBtn.disabled = false;
        saveBtn.textContent = "儲存商城";
    }
}

// ========================================
// 官方商城商品批次管理
// ========================================

function isShopProductMode() {

    return managementMode === "shops" &&
        !!currentShopId;

}


// ========================================
// 更新批次工具列
// ========================================

function updateShopBatchToolbar() {

    const panel =
        document.getElementById("shopBatchPanel");

    const selectAll =
        document.getElementById("selectAllShopProducts");

    const count =
        document.getElementById("selectedShopProductCount");

    const sourceFilter =
        document.getElementById("searchSourceStatus");

    const toolbar =
        document.querySelector(".product-toolbar");

    const show = isShopProductMode();

    panel.hidden = !show;
    sourceFilter.hidden = !show;

    toolbar.classList.toggle(
        "shop-mode",
        show
    );

    if (!show) return;

    const total = visibleShopProducts.length;

    const selected =
        selectedShopProductIds.size;

    const busy =
        isBatchUpdating || isShopListLoading;

    count.textContent =
        `已選取 ${selected} / ${total} 件`;

    selectAll.checked =
        total > 0 && selected === total;

    selectAll.indeterminate =
        selected > 0 && selected < total;

    selectAll.disabled =
        busy || total === 0;

    document.getElementById(
        "batchPublishBtn"
    ).disabled = busy || selected === 0;

    document.getElementById(
        "batchUnpublishBtn"
    ).disabled = busy || selected === 0;

    document.getElementById(
        "clearShopSelectionBtn"
    ).disabled = busy || selected === 0;

    sourceFilter.disabled = isBatchUpdating;


    // 同步每件商品的勾選狀態

    document.querySelectorAll(
        ".pv-product-check"
    ).forEach(input => {

        const checked =
            selectedShopProductIds.has(
                input.dataset.productId
            );

        input.checked = checked;
        input.disabled = busy;

        input.closest(".product-item")
            ?.classList.toggle(
                "pv-selected",
                checked
            );

    });

    document.querySelectorAll(
        ".pv-quick-publish, .pv-quick-unpublish"
    ).forEach(button => {

        button.disabled = busy;

    });

}


// ========================================
// 顯示商城商品統計
// ========================================

function renderShopProductStats() {

    const container =
        document.getElementById("shopProductStats");

    if (!container) return;

    const rows = visibleShopProducts;

    const stats = [

        {
            label: "篩選商品",
            count: rows.length,
            color: ""
        },

        {
            label: "上架中",
            count: rows.filter(
                p => p.is_active === true
            ).length,
            color: "stat-green"
        },

        {
            label: "已下架",
            count: rows.filter(
                p => p.is_active !== true
            ).length,
            color: "stat-red"
        },

        {
            label: "官方有貨",
            count: rows.filter(
                p => p.source_status === "in_stock"
            ).length,
            color: "stat-green"
        },

        {
            label: "官方預購中",
            count: rows.filter(
                p => p.source_status === "preorder"
            ).length,
            color: "stat-gold"
        },

        {
            label: "官方售完",
            count: rows.filter(
                p => p.source_status === "sold_out"
            ).length,
            color: "stat-red"
        },

        {
            label: "官方待確認",
            count: rows.filter(
                p => ![
                    "in_stock",
                    "preorder",
                    "sold_out"
                ].includes(p.source_status)
            ).length,
            color: ""
        }

    ];

    container.innerHTML = stats.map(s => `

        <div class="pv-shop-stat ${s.color}">

            <span>${s.label}</span>

            <strong>${s.count}</strong>

        </div>

    `).join("");

}


// ========================================
// 單件商品勾選
// ========================================

window.toggleShopProductSelection = function (
    productId,
    checked
) {

    if (
        !isShopProductMode() ||
        isBatchUpdating ||
        isShopListLoading
    ) return;

    const product = visibleShopProducts.find(
        p => p.id === productId
    );

    if (!product) return;

    if (checked) {

        selectedShopProductIds.add(productId);

    } else {

        selectedShopProductIds.delete(productId);

    }

    updateShopBatchToolbar();

};


// ========================================
// 全選篩選結果
// ========================================

function selectAllShopProducts(checked) {

    if (
        !isShopProductMode() ||
        isBatchUpdating ||
        isShopListLoading
    ) return;

    selectedShopProductIds.clear();

    if (checked) {

        visibleShopProducts.forEach(p => {

            selectedShopProductIds.add(p.id);

        });

    }

    updateShopBatchToolbar();

}


// ========================================
// 批次更新上下架狀態
// ========================================

async function updateShopProductsActive(
    productIds,
    active
) {

    if (
        !isShopProductMode() ||
        isBatchUpdating ||
        isShopListLoading ||
        isSavingProduct ||
        isLoadingProductImages
    ) return;


    // 避免編輯中的舊資料覆蓋批次更新結果

if (
    editingId ||
    !document.getElementById("productFormWrap")
        .classList.contains("form-collapsed")
) {

        alert("請先完成商品編輯並收起表單");

        return;

    }


    const shopId = currentShopId;

    const shop = shops.find(
        s => s.id === shopId
    );

    if (!shop) return;


    // 確認商品屬於目前商城及篩選結果

    const allowedIds = new Set(

        visibleShopProducts.map(p => p.id)

    );

    const ids = [...new Set(productIds)]
        .filter(id => allowedIds.has(id));

    if (!ids.length) {

        alert("請先選擇商品");

        return;

    }


    // 排除已經是目標狀態的商品

    const targetProducts =
        visibleShopProducts.filter(p =>

            ids.includes(p.id) &&
            p.is_active !== active

        );

    if (!targetProducts.length) {

        alert(
            active
                ? "選取商品皆已上架"
                : "選取商品皆已下架"
        );

        return;

    }


    const action = active ? "上架" : "下架";

    const targetIds =
        targetProducts.map(p => p.id);

    const blockedCount = targetProducts.filter(p =>

        !["in_stock", "preorder"]
            .includes(p.source_status) ||

        (
            p.source_status === "preorder" &&
            !p.preorder_deadline
        ) ||

        (
            p.preorder_deadline &&
            (
                !Number.isFinite(
                    new Date(p.preorder_deadline).getTime()
                ) ||

                new Date(p.preorder_deadline).getTime()
                    <= Date.now()
            )
        )

    ).length;


    let message =
        `商城：${shop.name}\n` +
        `確定${action} ${targetIds.length} 件商品？`;


    if (active) {

        if (shop.is_active) {

            message +=
                "\n\n注意：此商城已公開，" +
                "商品上架後會立即對客人顯示。";

        } else {

            message +=
                "\n\n商城尚未公開，" +
                "本次上架不會公開整個商城。";

        }


        if (blockedCount > 0) {

            message +=
                `\n其中 ${blockedCount} 件商品` +
                "因官方貨態或結單時間不可接單，" +
                "上架後仍會受到購買限制。";

        }

    }


    if (!confirm(message)) return;


    isBatchUpdating = true;
    isSavingProduct = true;

    updateShopBatchToolbar();


    const updatedIds = new Set();

    // 分批更新，避免大量商品造成請求網址過長

    const batchSize = 50;

    try {

        for (
            let i = 0;
            i < targetIds.length;
            i += batchSize
        ) {

            const batch = targetIds.slice(
                i,
                i + batchSize
            );

            const { data, error } = await supabase

                .from("products")

                .update({
                    is_active: active
                })

                .eq("shop_id", shopId)

                .in("id", batch)

                .select("id");

            if (error) throw error;

            for (const row of data || []) {

                updatedIds.add(row.id);

            }

        }


        const updated = updatedIds.size;

        alert(
            updated === targetIds.length

                ? `已成功${action} ${updated} 件商品 🎉`

                : `已${action} ${updated} 件商品，` +
                  `另有 ${targetIds.length - updated} 件` +
                  "未確認更新成功，請檢查列表。"
        );


    } catch (error) {

        console.error("批次更新失敗：", error);

        alert(
            `批次${action}未完整完成。\n` +
            `已確認更新：${updatedIds.size} 件。\n` +
            `${error.message}\n` +
            "請重新確認商品狀態。"
        );

    } finally {

        isBatchUpdating = false;
        isSavingProduct = false;

        selectedShopProductIds.clear();

        await loadProducts();

    }

}


// ========================================
// 單件商品快速上下架
// ========================================

window.quickShopProductActive = async function (
    productId,
    active
) {

    await updateShopProductsActive(
        [productId],
        active
    );

};

// ========================================
// 07｜商城切換及商品系列
// ========================================

async function switchManagementMode(
    mode,
    shopId = null
) {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    if (
        !document.getElementById("productFormWrap")
            .classList.contains("form-collapsed")
    ) {
        if (!confirm(
            "切換分類將清除尚未儲存的商品編輯內容，確定繼續？"
        )) {
            return;
        }
    }

    managementMode = mode;
    currentShopId = shopId;

    selectedShopProductIds.clear();

visibleShopProducts = [];

isShopListLoading = false;

document.getElementById(
    "searchSourceStatus"
).value = "";

updateShopBatchToolbar();

renderShopProductStats();

    // 讓前一次商品查詢失效
    productLoadVersion++;

    document.getElementById(
        "productList"
    ).innerHTML = "";

    expandedProducts.clear();

    resetForm();
    toggleProductForm(false);

    document.querySelectorAll(".pv-tab")
        .forEach(btn => {
            btn.classList.toggle(
                "active",
                btn.dataset.mode === mode
            );
        });

    const showProducts =
        mode === "general" ||
        (mode === "shops" && !!shopId);

    document.querySelector(
        ".product-form-card"
    ).hidden = !showProducts;

    document.querySelector(
        ".product-list-card"
    ).hidden = !showProducts;

    document.getElementById(
        "shopListPanel"
    ).hidden = !(mode === "shops" && !shopId);

    document.getElementById(
        "shopSettingsPanel"
    ).hidden = mode !== "settings";

    document.getElementById(
        "backToShopsBtn"
    ).hidden = !(mode === "shops" && !!shopId);

    document.getElementById("searchKeyword").value = "";
    document.getElementById("searchSeries").value = "";
    document.getElementById("searchStatus").value = "";

    const shop = shops.find(s => s.id === shopId);

    document.getElementById(
        "productListTitle"
    ).textContent = shop
        ? `${shop.name} 商品列表`
        : "一般商品列表";

    if (showProducts) {
        renderShopOptions(shopId || "");
        await loadProducts();
    }
}

async function openShop(shopId) {
    const shop = shops.find(s => s.id === shopId);

    if (!shop) return;

    await switchManagementMode("shops", shopId);
}

// 搜尋用系列選單

async function loadSearchSeriesOptions() {
    const select =
        document.getElementById("searchSeries");

    if (!select) return;

    const { data, error } = await supabase
        .from("product_series")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

    if (error) {
        console.error(
            "loadSearchSeriesOptions error:",
            error
        );

        return;
    }

    select.innerHTML =
        `<option value="">全部系列</option>`;

    data.forEach(s => {
        const option = document.createElement("option");

        option.value = s.id;
        option.textContent = s.name;

        select.appendChild(option);
    });
}

// 商品表單系列選單

async function loadSeriesOptions(selectedId = "") {
    const select =
        document.getElementById("series_id");

    if (!select) return;

    const { data, error } = await supabase
        .from("product_series")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

    if (error) {
        console.error(
            "loadSeriesOptions error:",
            error
        );

        return;
    }

    select.innerHTML =
        `<option value="">請選擇系列</option>`;

    data.forEach(s => {
        const option = document.createElement("option");

        option.value = s.id;
        option.textContent = s.name;

        if (String(selectedId) === String(s.id)) {
            option.selected = true;
        }

        select.appendChild(option);
    });
}

// 新增商品系列

window.createSeries = async function () {
    const name = prompt("請輸入系列名稱");

    if (!name || !name.trim()) return;

    const { data, error } = await supabase
        .from("product_series")
        .insert({
            name: name.trim()
        })
        .select()
        .single();

    if (error) {
        console.error("createSeries error:", error);
        alert("系列建立失敗，可能名稱重複");
        return;
    }

    await loadSeriesOptions(data.id);
    await loadSearchSeriesOptions();

    alert("系列建立完成");
};

// ========================================
// 08｜商品規格管理
// ========================================

window.addVariant = function () {
    const id = crypto.randomUUID();

    variants.push({
        id,
        dbId: null,
        group_name: "",
        name: "",
        price: 0,
        stock: 0,
        isDeleted: false
    });

    renderVariants();
};

// 顯示商品規格

function renderVariants() {
    const container =
        document.getElementById("variants");

    container.innerHTML = "";

    const visibleVariants = sortVariants(
        variants.filter(v => !v.isDeleted)
    );

    if (visibleVariants.length === 0) {
        container.innerHTML = `
            <div class="helper-text">
                目前尚未新增規格
            </div>
        `;

        return;
    }

    visibleVariants.forEach(v => {
        const div = document.createElement("div");

        div.className = "variant";

        div.innerHTML = `
            <input
                placeholder="${pvEscape(
                document.getElementById("shop_id").value
                ? document.getElementById("name").value.trim()
             || "品名 / 款式（可不填）"
               : "品名 / 款式（可不填）"
              )}"
                value="${pvEscape(v.group_name || "")}"
                oninput="updateVariant('${v.id}', 'group_name', this.value)">

            <input
                placeholder="規格名稱"
                value="${pvEscape(v.name || "")}"
                oninput="updateVariant('${v.id}', 'name', this.value)">

            <input
                placeholder="價格"
                type="number"
                min="0"
                value="${v.price || 0}"
                oninput="updateVariant('${v.id}', 'price', this.value)">

            <input
                placeholder="庫存數量"
                type="number"
                min="0"
                value="${v.stock || 0}"
                oninput="updateVariant('${v.id}', 'stock', this.value)">

            <button
                type="button"
                onclick="removeVariant('${v.id}')">
                刪除
            </button>
        `;

        container.appendChild(div);
    });
}

// 更新規格暫存資料

window.updateVariant = function (id, field, value) {
    const v = variants.find(
        x => String(x.id) === String(id)
    );

    if (!v) return;

    v[field] = ["price", "stock"].includes(field)
        ? Number(value)
        : value;
};

// 移除規格

window.removeVariant = function (id) {
    const target = variants.find(
        v => String(v.id) === String(id)
    );

    if (!target) return;

    if (target.dbId) {
        // 舊規格先標記，儲存時才停用
        target.isDeleted = true;

    } else {
        // 尚未存入資料庫的新規格直接移除
        variants = variants.filter(
            v => String(v.id) !== String(id)
        );
    }

    renderVariants();
};


// ========================================
// 官方商城結單模式管理
// ========================================

// 將資料庫時間轉為表單本地時間

function deadlineToLocalInput(value) {

    if (!value) return "";

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {
        return "";
    }

    return new Date(
        date.getTime() -
        date.getTimezoneOffset() * 60000
    )
        .toISOString()
        .slice(0, 16);

}


// 取得自動結單設定

function getAutoDeadlinePlan() {

    const shopId =
        document.getElementById("shop_id").value;

    const product = deadlineEditProduct;

    // 必須為原本所屬的官方商城商品

    if (
        !shopId ||
        !product ||
        product.id !== editingId ||
        product.shop_id !== shopId
    ) {
        return null;
    }

    // 原本已使用自動模式：
    // 保留資料庫既有結單日期

    if (product.preorder_deadline_mode === "auto") {

        return {
            deadline: product.preorder_deadline || null
        };

    }

    // 手動切換自動模式時，
    // 必須具有可確認的官方資料

    if (!product.source_url) {
        return null;
    }

    const shop = shops.find(
        s => s.id === shopId
    );

    if (
        !shop ||
        shop.preorder_buffer_days == null
    ) {
        return null;
    }

    const bufferDays = Number(
        shop.preorder_buffer_days
    );

    if (
        !Number.isInteger(bufferDays) ||
        bufferDays < 0
    ) {
        return null;
    }

    // 官方有貨，不需要預購結單日期

    if (product.source_status === "in_stock") {

        return {
            deadline: null
        };

    }

    // 無法確認貨態或官方日期時，
    // 不允許由手動切換為自動

    if (
        product.source_status !== "preorder" ||
        !product.source_preorder_end
    ) {
        return null;
    }

    const sourceDate =
        product.source_preorder_end;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) {
        return null;
    }

    const dateCheck = new Date(
        `${sourceDate}T00:00:00Z`
    );

    if (
        !Number.isFinite(dateCheck.getTime()) ||
        dateCheck.toISOString().slice(0, 10) !== sourceDate
    ) {
        return null;
    }

    // 統一依臺灣時間 23:59 結單

    const officialDeadline = new Date(
        `${sourceDate}T23:59:00+08:00`
    );

    const calculatedDeadline = new Date(

        officialDeadline.getTime() -
        bufferDays * 86400000

    );

    if (!Number.isFinite(calculatedDeadline.getTime())) {
        return null;
    }

    return {

        deadline: calculatedDeadline.toISOString()

    };

}


// 更新結單模式畫面

window.refreshDeadlineMode = function () {

    const shopId =
        document.getElementById("shop_id").value;

    const wrap =
        document.getElementById("deadlineModeWrap");

    const mode =
        document.getElementById("preorder_deadline_mode");

    const input =
        document.getElementById("preorder_deadline");

    const hint =
        document.getElementById("deadlineModeHint");

    if (!wrap || !mode || !input || !hint) {
        return;
    }

    // 一般商品維持原本手動設定

    if (!shopId) {

        wrap.style.display = "none";

        mode.value = "manual";

        input.disabled = false;

        hint.textContent = "";

        return;

    }

    wrap.style.display = "block";

    const plan = getAutoDeadlinePlan();

    const autoOption = mode.querySelector(
        'option[value="auto"]'
    );

    autoOption.disabled = !plan;

    if (!plan) {

        mode.value = "manual";

        input.disabled = false;

        hint.textContent =
            "尚未具備可確認的官方結單資料，請使用手動模式。";

        return;

    }

    if (mode.value === "auto") {

        input.disabled = true;

        input.value = deadlineToLocalInput(
            plan.deadline
        );

        const shop = shops.find(
            s => s.id === shopId
        );

        hint.textContent =

            "官方結單：" +
            (
                deadlineEditProduct?.source_preorder_end ||
                "未設定"
            ) +

            "｜提前 " +
            (
                shop?.preorder_buffer_days ??
                "未確認"
            ) +

            " 天";

    } else {

        input.disabled = false;

        hint.textContent =
            "手動設定的結單日期不會由結單同步功能覆蓋。";

    }

};


// 產生儲存用結單欄位

async function getDeadlineFields(shopId) {

    const mode = shopId

        ? document.getElementById(
            "preorder_deadline_mode"
        ).value

        : "manual";

    if (mode === "auto") {

        const plan = getAutoDeadlinePlan();

        if (!plan) {

            throw new Error(
                "無法確認官方結單資料，已停止儲存"
            );

        }

        // 原本已使用自動模式：
        // 不將表單上的日期重新寫入資料庫

        if (
            deadlineEditProduct?.preorder_deadline_mode
                === "auto" &&
            deadlineEditProduct.shop_id === shopId
        ) {

            return {

                preorder_deadline_mode: "auto"

            };

        }

        // 手動切換自動時重新確認商城設定

        const currentShop = shops.find(
            s => s.id === shopId
        );

        const { data: latestShop, error } =
            await supabase
                .from("shops")
                .select("preorder_buffer_days")
                .eq("id", shopId)
                .single();

        if (
            error ||
            !latestShop ||
            latestShop.preorder_buffer_days !==
                currentShop?.preorder_buffer_days
        ) {

            throw new Error(
                "商城提前結單設定已變更，請重新整理後再操作"
            );

        }

        return {

            preorder_deadline_mode: "auto",

            preorder_deadline: plan.deadline

        };

    }

    // 手動結單模式

    const input = document.getElementById(
        "preorder_deadline"
    ).value;

    let deadline = input

        ? new Date(input).toISOString()

        : null;

    // 日期未修改時保留資料庫原始時間精度

    if (
        deadlineEditProduct &&
        input === deadlineToLocalInput(
            deadlineEditProduct.preorder_deadline
        )
    ) {

        deadline =
            deadlineEditProduct.preorder_deadline || null;

    }

    return {

        preorder_deadline_mode: "manual",

        preorder_deadline: deadline

    };

}
// ========================================
// 09｜商品表單驗證及儲存
// ========================================

function validateProductForm() {
    const name =
        document.getElementById("name").value.trim();

    const series_id =
        document.getElementById("series_id").value || "";

    const preorder_type =
        document.getElementById("preorder_type").value;

    const display_status =
        document.getElementById("display_status").value;

    const preorder_deadline =
        document.getElementById("preorder_deadline").value;

    const deposit_required =
        document.getElementById(
            "deposit_required"
        ).value === "true";

    const deposit_amount =
        Number(
            document.getElementById("deposit_amount").value || 0
        );

    const activeVariants =
        variants.filter(v => !v.isDeleted);

    if (!name) {
        alert("請輸入商品名稱");
        return false;
    }

    if (!series_id) {
        alert("請選擇商品系列");
        return false;
    }

    if (
        display_status === "current" &&
        !preorder_deadline
    ) {
        alert("目前限時填單商品請設定結單日期 / 時間");
        return false;
    }

    if (activeVariants.length === 0) {
        alert("請至少新增一個規格");
        return false;
    }

    if (
        preorder_type === "limited" &&
        deposit_required &&
        (isNaN(deposit_amount) || deposit_amount < 0)
    ) {
        alert("限量預購若需訂金，請輸入正確的訂金金額");
        return false;
    }

    for (const v of activeVariants) {
        if (!v.name || !v.name.trim()) {
            alert("規格名稱不可空白");
            return false;
        }

        if (
            isNaN(Number(v.price)) ||
            Number(v.price) < 0
        ) {
            alert(
                `規格「${v.name || "未命名規格"}」的價格不正確`
            );

            return false;
        }

        if (
            isNaN(Number(v.stock)) ||
            Number(v.stock) < 0
        ) {
            alert(
                `規格「${v.name || "未命名規格"}」的庫存不正確`
            );

            return false;
        }
    }

    return true;
}

// 儲存商品及圖片

window.saveProduct = async function () {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    if (!validateProductForm()) return;

    isSavingProduct = true;

    const submitBtn =
        document.getElementById("submitBtn");

    const isEditMode = !!editingId;

    if (submitBtn) {
        submitBtn.disabled = true;

        submitBtn.textContent = isEditMode
            ? "更新中..."
            : "送出中...";
    }

    try {
        const name =
            document.getElementById("name").value.trim();

        const sort_order =
            Number(
                document.getElementById("sort_order").value ||
                9999
            );

        const series_id =
            document.getElementById("series_id").value || null;

        const shop_id =
            document.getElementById("shop_id").value || null;

        const is_active =
            document.getElementById("is_active").value === "true";

        const preorder_type =
            document.getElementById("preorder_type").value;

        const display_status =
            document.getElementById("display_status").value;

const deadlineFields = await getDeadlineFields(
    shop_id
);

        const deposit_required =
            document.getElementById(
                "deposit_required"
            ).value === "true";

        const deposit_amount = deposit_required
            ? Number(
                document.getElementById("deposit_amount").value || 0
            )
            : 0;

        const desc =
            document.getElementById("desc").value.trim();

        const release_date =
            document.getElementById("release_date").value;

        const preorder_note =
            document.getElementById("preorder_note").value.trim();

        const payment_method =
            document.getElementById("payment_method").value.trim();

        const second_payment_rule =
            document.getElementById("second_payment_rule").value;

        const event_registration_enabled =
            document.getElementById(
                "event_registration_enabled"
            ).value === "true";

        const shipping_method =
            document.getElementById("shipping_method").value.trim();

        let productId = null;

        // ----------------------------------------
        // 更新既有商品
        // ----------------------------------------

if (editingId) {

    // 確認商品編輯快照存在

    if (
        !deadlineEditProduct ||
        deadlineEditProduct.id !== editingId
    ) {

        alert("商品編輯資料異常，請重新開啟商品");

        return;

    }

    let updateQuery = supabase

        .from("products")

        .update({

            shop_id,
            release_date,
            name,
            sort_order,
            description: desc,
            preorder_type,
            display_status,

            ...deadlineFields,

            deposit_required,
            deposit_amount,
            preorder_note,
            payment_method,
            second_payment_rule,
            event_registration_enabled,
            shipping_method,
            series_id,
            is_active

        })

        .eq("id", editingId);


    // ====================================
    // 官方商城資料防覆蓋檢查
    // ====================================

    if (
        shop_id ||
        deadlineEditProduct.shop_id
    ) {

        const expectedFields = [

            "shop_id",

            "source_url",

            "source_status",

            "source_preorder_end",

            "preorder_deadline",

            "preorder_deadline_mode"

        ];

        for (const field of expectedFields) {

            const expectedValue =
                deadlineEditProduct[field];

            if (expectedValue == null) {

                updateQuery = updateQuery.is(
                    field,
                    null
                );

            } else {

                updateQuery = updateQuery.eq(
                    field,
                    expectedValue
                );

            }

        }

    }


    const {

        data: updatedProduct,

        error

    } = await updateQuery

        .select("id")

        .maybeSingle();


    if (error) {

        console.error(error);

        alert(
            "更新失敗：" + error.message
        );

        return;

    }


    // 若資料已被其他程序修改，
    // 更新條件不成立，不繼續儲存規格及圖片

    if (!updatedProduct) {

        alert(
            "商品資料已變更或無法更新，" +
            "本次儲存已停止。" +
            "\n請重新開啟商品後再操作。"
        );

        return;

    }

    productId = editingId;

        } else {

            // ------------------------------------
            // 新增商品
            // ------------------------------------

            const {
                data: product,
                error
            } = await supabase
                .from("products")
                .insert({
                    shop_id,
                    release_date,
                    name,
                    sort_order,
                    description: desc,
                    preorder_type,
                    display_status,
                    ...deadlineFields,
                    deposit_required,
                    deposit_amount,
                    preorder_note,
                    payment_method,
                    second_payment_rule,
                    event_registration_enabled,
                    shipping_method,
                    series_id,
                    is_active
                })
                .select()
                .single();

            if (error) {
                console.error(error);
                alert("新增失敗");
                return;
            }

            productId = product.id;
        }

        // ----------------------------------------
        // 規格同步
        // ----------------------------------------

        const activeVariants =
            variants.filter(v => !v.isDeleted);

        const deletedVariants =
            variants.filter(v => v.isDeleted && v.dbId);

        // 1. 更新舊規格

        for (const v of activeVariants.filter(v => v.dbId)) {
            const {
                error: updateVariantError
            } = await supabase
                .from("product_variants")
                .update({
                    group_name: v.group_name?.trim() || null,
                    name: v.name,
                    price: Number(v.price || 0),
                    stock: Number(v.stock || 0),
                    is_active: true
                })
                .eq("id", v.dbId);

            if (updateVariantError) {
                console.error(
                    "update variant error:",
                    updateVariantError
                );

                alert(
                    `規格更新失敗：${v.name || "未命名規格"}`
                );

                return;
            }
        }

        // 2. 新增新規格

        const newVariants =
            activeVariants.filter(v => !v.dbId);

        if (newVariants.length > 0) {
            const insertData = newVariants.map(v => ({
                product_id: productId,
                group_name: v.group_name?.trim() || null,
                name: v.name,
                price: Number(v.price || 0),
                stock: Number(v.stock || 0),
                is_active: true
            }));

            const {
                error: insertVariantError
            } = await supabase
                .from("product_variants")
                .insert(insertData);

            if (insertVariantError) {
                console.error(
                    "insert variant error:",
                    insertVariantError
                );

                alert("新增規格失敗");
                return;
            }
        }

        // 3. 停用被移除的舊規格

        for (const v of deletedVariants) {
            const {
                error: deactivateVariantError
            } = await supabase
                .from("product_variants")
                .update({
                    is_active: false
                })
                .eq("id", v.dbId);

            if (deactivateVariantError) {
                console.error(
                    "deactivate variant error:",
                    deactivateVariantError
                );

                alert(`停用規格失敗：${v.name}`);
                return;
            }
        }

        // ----------------------------------------
        // 圖片同步
        // ----------------------------------------

        // 1. 上傳新圖片

        for (const img of productImages) {
            if (
                !img.dbId &&
                img.file &&
                !img.image_url
            ) {
                img.image_url =
                    await uploadSingleImage(img.file);
            }
        }

        // 2. 新增或更新圖片紀錄

        for (
            let index = 0;
            index < productImages.length;
            index++
        ) {
            const img = productImages[index];

            const imageData = {
                product_id: productId,
                image_url: img.image_url,
                sort_order: index,
                image_label:
                    img.image_label?.trim() ||
                    `圖${numberToChinese(index + 1)}`
            };

            if (img.dbId) {
                // 已存在的圖片只更新名稱及順序

                const { error } = await supabase
                    .from("product_images")
                    .update({
                        image_label: imageData.image_label,
                        sort_order: imageData.sort_order
                    })
                    .eq("id", img.dbId)
                    .eq("product_id", productId);

                if (error) {
                    throw new Error(
                        "圖片更新失敗：" + error.message
                    );
                }

            } else {
                // 新圖片建立資料庫紀錄

                const { data, error } = await supabase
                    .from("product_images")
                    .insert(imageData)
                    .select()
                    .single();

                if (error) {
                    throw new Error(
                        "新增圖片失敗：" + error.message
                    );
                }

                img.dbId = data.id;
                img.file = null;

                if (img.previewUrl) {
                    URL.revokeObjectURL(img.previewUrl);
                    img.previewUrl = null;
                }
            }

            img.image_label = imageData.image_label;
        }

        // 3. 刪除圖片紀錄及清理 Storage

        if (deletedImageIds.length > 0) {
            const {
                data: deletedImages,
                error
            } = await supabase
                .from("product_images")
                .delete()
                .eq("product_id", productId)
                .in("id", [...new Set(deletedImageIds)])
                .select("image_url");

            if (error) {
                throw new Error(
                    "刪除圖片失敗：" + error.message
                );
            }

            deletedImageIds = [];

            const deletedUrls =
                (deletedImages || [])
                    .map(img => img.image_url);

            const failed =
                await cleanupUnusedImages(deletedUrls);

            if (failed.length > 0) {
                alert(
                    `圖片紀錄已更新，但有 ${failed.length} 張 Storage 圖片未能清理。`
                );
            }
        }

        renderImages();

        alert("完成 🎉");

        const wasEditing = !!editingId;

        await loadProducts();

        if (wasEditing) {
            isSavingProduct = false;
            await editProduct(productId);

        } else {
            resetForm();
        }

    } catch (error) {
        console.error("saveProduct error:", error);

        alert(
            error.message +
            "\n部分資料可能已儲存，請重新確認商品內容。"
        );

        renderImages();

    } finally {
        isSavingProduct = false;

        if (submitBtn) {
            submitBtn.disabled = false;

            submitBtn.textContent = editingId
                ? "更新商品"
                : "送出商品";
        }
    }
};

// ========================================
// 10｜商品列表及詳情
// ========================================

// 展開／收合商品詳情

window.toggleProductVariants = function (productId) {
    if (expandedProducts.has(productId)) {
        expandedProducts.delete(productId);

    } else {
        expandedProducts.add(productId);
    }

    loadProducts();
};

// 載入商品

window.loadProducts = async function () {

    if (isBatchUpdating) return;

    const loadVersion = ++productLoadVersion;

    selectedShopProductIds.clear();

visibleShopProducts = [];

isShopListLoading = isShopProductMode();

updateShopBatchToolbar();

renderShopProductStats();

    const keyword =
        document.getElementById("searchKeyword")?.value.trim() || "";

    const searchSeries =
        document.getElementById("searchSeries")?.value || "";

    const searchStatus =
        document.getElementById("searchStatus")?.value || "";

        const searchSourceStatus =
    isShopProductMode()

        ? document.getElementById(
            "searchSourceStatus"
        ).value

        : "";

    let query = supabase
        .from("products")
        .select(`
            *,
            product_series (
                id,
                name
            )
        `)
        .order("created_at", { ascending: false })
.order("id", { ascending: true });

    // 區分一般商品及官方商城商品

    if (managementMode === "general") {
        query = query.is("shop_id", null);

    } else if (
        managementMode === "shops" &&
        currentShopId
    ) {
        query = query.eq(
            "shop_id",
            currentShopId
        );

    } else {
        return;
    }

    // 系列篩選

    if (searchSeries) {
        query = query.eq("series_id", searchSeries);
    }

    // 狀態篩選

    if (searchStatus !== "") {
        query = query.eq(
            "is_active",
            searchStatus === "true"
        );
    }

    // 關鍵字搜尋

    if (keyword) {
        query = query.or(
            `name.ilike.%${keyword}%,description.ilike.%${keyword}%`
        );
    }

    let data = [];
let error = null;

if (isShopProductMode()) {

    // 官方商城分批讀取全部符合條件的商品

    const pageSize = 100;

    for (
        let offset = 0;
        ;
        offset += pageSize
    ) {

        const result = await query.range(
            offset,
            offset + pageSize - 1
        );

        if (loadVersion !== productLoadVersion) {
            return;
        }

        if (result.error) {

            error = result.error;

            break;

        }

        const rows = result.data || [];

        data.push(...rows);

        if (rows.length < pageSize) {
            break;
        }

    }

} else {

    // 一般商品保留原本的查詢方式

    const result = await query;

    data = result.data || [];
    error = result.error;

}

    // 已切換商城或重新查詢，停止舊查詢

    if (loadVersion !== productLoadVersion) {
        return;
    }

 if (error) {

    console.error("loadProducts error:", error);

    isShopListLoading = false;

    visibleShopProducts = [];

    selectedShopProductIds.clear();

    document.getElementById(
        "productList"
    ).textContent = "商品讀取失敗，請重新搜尋。";

    updateShopBatchToolbar();

    renderShopProductStats();

    return;

}

    const container =
        document.getElementById("productList");

    container.innerHTML = "";

 for (const p of data) {

    if (
        loadVersion !== productLoadVersion
    ) return;


    // 官方商城貨態篩選

    if (isShopProductMode() && searchSourceStatus) {

        const status = [

            "in_stock",
            "preorder",
            "sold_out"

        ].includes(p.source_status)

            ? p.source_status

            : "unknown";


        if (status !== searchSourceStatus) {

            continue;

        }

    }


    // 讀取啟用中的商品規格

        const {
            data: variantRows
        } = await supabase
            .from("product_variants")
            .select("*")
            .eq("product_id", p.id)
            .eq("is_active", true);

        // 讀取商品圖片

        const { data: images } = await supabase
            .from("product_images")
            .select("*")
            .eq("product_id", p.id)
            .order("sort_order");

        // 前端補充關鍵字過濾

        if (keyword) {
            const textPool = [
                p.name || "",
                p.description || "",
                p.product_series?.name || "",

                ...(variantRows || []).flatMap(v => [
                    v.group_name || "",
                    v.name || ""
                ])

            ].join(" ").toLowerCase();

            if (!textPool.includes(keyword.toLowerCase())) {
                continue;
            }
        }

if (loadVersion !== productLoadVersion) {
    return;
}

if (isShopProductMode()) {

    visibleShopProducts.push(p);

}

const div = document.createElement("div");

div.className = "product-item";

        const isExpanded =
            expandedProducts.has(p.id);

        const sortedVariantRows =
            sortVariants(variantRows || []);

        const variantLines = sortedVariantRows.map(v =>
            `- ${v.group_name ? `${v.group_name} / ` : ""}${v.name} / ${v.price} / 庫存：${v.stock || 0}`
        );

        const hasMoreThanThree =
            variantLines.length > 3;

        const visibleVariantRows = isExpanded
            ? sortedVariantRows
            : sortedVariantRows.slice(0, 3);

        // ----------------------------------------
        // 商品列表 HTML
        // ----------------------------------------

        div.innerHTML = `

            <div class="pv-row">

                <div class="pv-thumb">

                    ${images?.length
                        ? `<img
                            loading="lazy"
                            src="${pvEscape(images[0].image_url)}"
                            alt="商品圖片">`
                        : "<span>無圖片</span>"
                    }

                </div>

<div class="pv-name">

    ${p.shop_id && isShopProductMode() ? `

        <label class="pv-product-select">

            <input type="checkbox"

                   class="pv-product-check"

                   data-product-id="${pvEscape(p.id)}"

                   onchange="toggleShopProductSelection(
                       '${p.id}',
                       this.checked
                   )"

                   disabled>

            選取商品

        </label>

    ` : ""}

    <b>${pvEscape(p.name)}</b>

                    <div class="small-muted">

                        ${pvEscape(
                            p.product_series?.name || "未分類"
                        )}

                        · 順序

                        ${pvEscape(p.sort_order ?? 9999)}

                    </div>

                    ${p.event_registration_enabled === true
                        ? '<span class="pv-event">活動登記</span>'
                        : ""
                    }

                </div>

                <div class="pv-cell">

                    <small>售價</small>

                    <strong>
                        ${sortedVariantRows.length
                            ? pvPrice(sortedVariantRows)
                            : "—"
                        }
                    </strong>

                    <small>
                        ${sortedVariantRows.length} 筆規格
                    </small>

                </div>

                <div class="pv-cell">

                    <small>庫存合計</small>

                    <strong>
                        ${sortedVariantRows.reduce(
                            (n, v) => n + Number(v.stock || 0),
                            0
                        )}
                    </strong>

                </div>

                <div class="pv-cell">

                    <span class="${p.is_active
                        ? "pv-active"
                        : "pv-inactive"}">

                        ${p.is_active
                            ? "上架中"
                            : "已下架"}

                    </span>

                    ${p.shop_id
                        ? sourceStatusBadge(p.source_status)
                        : ""
                    }

                    <small>
                        ${p.preorder_type === "limited"
                            ? "限量預購"
                            : p.preorder_type === "instock"
                                ? "現貨"
                                : "一般預購"
                        }
                    </small>

                    <small>
                        ${p.display_status === "current"
                            ? "目前限時填單"
                            : p.display_status === "instock"
                                ? "現貨商品"
                                : "持續預購"
                        }
                    </small>

                </div>

                <div class="pv-cell">

                    <small>結單時間</small>
                    ${p.shop_id ? `

    <small style="color:${
        p.preorder_deadline_mode === "auto"
            ? "#18724c"
            : "#a96e4d"
    };font-weight:600;">

        ${
            p.preorder_deadline_mode === "auto"
                ? "自動結單"
                : "手動結單"
        }

    </small>

` : ""}

                    <span>
                        ${p.preorder_deadline
                            ? new Date(
                                p.preorder_deadline
                            ).toLocaleString("zh-TW")
                            : "未設定"
                        }
                    </span>

                    <small>
                        上架：
                        ${pvEscape(p.release_date || "未設定")}
                    </small>

                </div>

                <div class="pv-actions">

                ${p.shop_id && isShopProductMode() ? `

    <button type="button"

        class="${p.is_active
            ? "pv-quick-unpublish"
            : "pv-quick-publish"}"

        onclick="quickShopProductActive(
            '${p.id}',
            ${!p.is_active}
        )"

        disabled>

        ${p.is_active
            ? "下架"
            : "上架"}

    </button>

` : ""}

                    <button
                        type="button"
                        onclick="editProduct('${p.id}')">
                        編輯
                    </button>

                    <button
                        type="button"
                        class="btn-danger"
                        onclick="deleteProduct('${p.id}')">
                        刪除
                    </button>

                    <button
                        type="button"
                        class="toggle-variants-btn"
                        onclick="toggleProductVariants('${p.id}')">

                        ${isExpanded
                            ? "▲ 收合"
                            : "▼ 詳情"}

                    </button>

                </div>

            </div>

            <!-- 商品規格表格 -->

            <div class="pv-variants">

                <div class="pv-variant-head">
                    <span>品名／款式</span>
                    <span>規格</span>
                    <span>售價</span>
                    <span>庫存</span>
                </div>

                ${visibleVariantRows.map(v => `

                    <div class="pv-variant-line">

                        <span>
                            ${pvEscape(
                                v.group_name?.trim() ||
                                (p.shop_id ? p.name : "—")
                            )}
                        </span>

                        <span>

                            ${pvEscape(v.name)}

                            ${p.shop_id
                                ? sourceStatusBadge(v.source_status)
                                : ""
                            }

                        </span>

                        <span>
                            NT$ ${Number(
                                v.price || 0
                            ).toLocaleString("zh-TW")}
                        </span>

                        <span>
                            ${Number(v.stock || 0)}
                        </span>

                    </div>

                `).join("")}

                ${!isExpanded && hasMoreThanThree
                    ? `<button
                        class="toggle-variants-btn"
                        type="button"
                        onclick="toggleProductVariants('${p.id}')">

                        展開其餘 ${variantLines.length - 3} 筆

                    </button>`
                    : ""
                }

            </div>

            <!-- 展開商品詳細資訊 -->

            ${isExpanded ? `

                <div class="pv-detail">

                    <div>

                        <b>販售資訊</b>

                        ${p.shop_id ? `

                            <div class="pv-source-detail">

                                <div>
                                    ${sourceStatusBadge(p.source_status)}
                                </div>

                                <div>
                                    官方結單：
                                    ${pvEscape(
                                        p.source_preorder_end || "未設定"
                                    )}
                                </div>

                                <div>
                                    官方出貨：
                                    ${pvEscape(
                                        p.source_shipping_note || "未提供"
                                    )}
                                </div>

                                <div>
                                    搜尋標籤：
                                    ${pvEscape(
                                        (p.source_tags || []).join("、") ||
                                        "無"
                                    )}
                                </div>

                                ${safeSourceUrl(p.source_url) ? `

                                    <a
                                        href="${pvEscape(
                                            safeSourceUrl(p.source_url)
                                        )}"
                                        target="_blank"
                                        rel="noopener noreferrer">

                                        查看官方商品頁 ↗

                                    </a>

                                ` : ""}

                            </div>

                        ` : ""}

                        <div>

                            二補：

                            ${p.second_payment_rule === "required"
                                ? "需要二補"
                                : p.second_payment_rule === "possible"
                                    ? "如產生額外費用需二補"
                                    : "不用二補"
                            }

                        </div>

                        <div>

                            訂金：

                            ${p.deposit_required
                                ? "NT$ " + Number(p.deposit_amount || 0)
                                : "不需訂金"
                            }

                        </div>

                        <div>
                            付款：
                            ${pvEscape(p.payment_method || "未設定")}
                        </div>

                        <div>
                            配送：
                            ${pvEscape(p.shipping_method || "未設定")}
                        </div>

                        <div>
                            建立時間：
                            ${new Date(p.created_at).toLocaleString()}
                        </div>

                    </div>

                    <div>

                        <b>商品描述／預購說明</b>

                        <div class="pv-description">
                            ${pvEscape(p.description || "—")}
                        </div>

                        <div class="pv-description">
                            ${pvEscape(p.preorder_note || "")}
                        </div>

                    </div>

                    <div class="pv-gallery">

                        ${(images || []).map(img => `

                            <figure>

                                <img
                                    loading="lazy"
                                    src="${pvEscape(img.image_url)}"
                                    alt="商品圖片">

                                <figcaption>
                                    ${pvEscape(img.image_label || "")}
                                </figcaption>

                            </figure>

                        `).join("")}

                    </div>

                </div>

            ` : ""}

        `;

        if (loadVersion !== productLoadVersion) {
            return;
        }

        container.appendChild(div);
    }

    if (loadVersion !== productLoadVersion) {
        return;
    }

    if (!container.innerHTML) {
        container.innerHTML = `
            <div style="color:#666;">
                查無符合商品
            </div>
        `;
    }

    // 更新商城商品統計及批次操作

isShopListLoading = false;

renderShopProductStats();

updateShopBatchToolbar();
};

// ========================================
// 11｜編輯、刪除及重置商品
// ========================================

// 編輯商品

window.editProduct = async function (id) {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    isLoadingProductImages = true;

    try {
        resetImageState();

        editingId = id;

        setFormMode(true);
        toggleProductForm(true);

        const formCard =
            document.querySelector(".product-form-card");

        if (formCard) {
            formCard.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }

        // 讀取主商品

        const {
            data: product,
            error: productError
        } = await supabase
            .from("products")
            .select("*")
            .eq("id", id)
            .single();

        if (productError || !product) {
            console.error(
                "editProduct product error:",
                productError
            );

            alert("讀取商品失敗");

            resetForm();
            return;
        }

        // 讀取商品規格

        const {
            data: vData,
            error: variantReadError
        } = await supabase
            .from("product_variants")
            .select("*")
            .eq("product_id", id)
            .eq("is_active", true);

        if (variantReadError) {
            console.error(
                "editProduct variants error:",
                variantReadError
            );

            alert("讀取商品規格失敗");

            resetForm();
            return;
        }

        // 讀取商品圖片

        const {
            data: images,
            error: imageReadError
        } = await supabase
            .from("product_images")
            .select("*")
            .eq("product_id", id)
            .order("sort_order");

        if (imageReadError) {
            console.error(
                "editProduct images error:",
                imageReadError
            );

            alert("讀取商品圖片失敗");

            resetForm();
            return;
        }

        // ----------------------------------------
        // 帶入商品表單資料
        // ----------------------------------------

        document.getElementById(
            "release_date"
        ).value = product.release_date || "";

        document.getElementById(
            "name"
        ).value = product.name || "";

        document.getElementById(
            "sort_order"
        ).value = product.sort_order || 9999;

        document.getElementById(
            "desc"
        ).value = product.description || "";

        document.getElementById(
            "preorder_type"
        ).value = product.preorder_type || "normal";

        document.getElementById(
            "display_status"
        ).value = product.display_status || "ongoing";

        // 結單日期轉換為本地時間

        if (product.preorder_deadline) {
            const deadline =
                new Date(product.preorder_deadline);

            const localDeadline = new Date(
                deadline.getTime() -
                deadline.getTimezoneOffset() * 60000
            )
                .toISOString()
                .slice(0, 16);

            document.getElementById(
                "preorder_deadline"
            ).value = localDeadline;

        } else {
            document.getElementById(
                "preorder_deadline"
            ).value = "";
        }

        document.getElementById(
            "deposit_required"
        ).value = String(product.deposit_required || false);

        document.getElementById(
            "deposit_amount"
        ).value = product.deposit_amount || 0;

        document.getElementById(
            "preorder_note"
        ).value = product.preorder_note || "";

        document.getElementById(
            "payment_method"
        ).value = product.payment_method || "";

        document.getElementById(
            "second_payment_rule"
        ).value = product.second_payment_rule || "none";

        document.getElementById(
            "event_registration_enabled"
        ).value = String(
            product.event_registration_enabled === true
        );

        document.getElementById(
            "shipping_method"
        ).value = product.shipping_method || "";

        document.getElementById(
            "is_active"
        ).value = String(product.is_active);

        toggleDepositFields();
        toggleDepositAmount();

        await loadSeriesOptions(product.series_id || "");

        renderShopOptions(product.shop_id || "");

        // 保留編輯時的原始商品資料

deadlineEditProduct = {
    ...product
};


// 帶入商品原本的結單模式

document.getElementById(
    "preorder_deadline_mode"
).value =

    product.shop_id &&
    product.preorder_deadline_mode === "auto"

        ? "auto"

        : "manual";


// 更新結單模式畫面

refreshDeadlineMode();

        // 帶入商品規格

        variants = vData.map(v => ({
            id: crypto.randomUUID(),
            dbId: v.id,
            group_name: v.group_name || "",
            name: v.name,
            price: Number(v.price || 0),
            stock: Number(v.stock || 0),
            isDeleted: false
        }));

        renderVariants();

        // 帶入原有商品圖片

        productImages = (images || []).map((img, index) => ({
            id: crypto.randomUUID(),
            dbId: img.id,
            file: null,
            image_url: img.image_url,
            previewUrl: null,

            image_label:
                img.image_label ||
                `圖${numberToChinese(index + 1)}`
        }));

        deletedImageIds = [];

        renderImages();

    } catch (error) {
        console.error("editProduct error:", error);

        alert("讀取商品資料失敗");

        resetForm();

    } finally {
        isLoadingProductImages = false;
    }
};

// 刪除商品及清理 Storage

window.deleteProduct = async function (id) {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    if (!confirm("確定刪除？")) {
        return;
    }

    isSavingProduct = true;

    try {
        // 1. 先取得商品原有圖片

        const {
            data: images,
            error: imageError
        } = await supabase
            .from("product_images")
            .select("image_url")
            .eq("product_id", id);

        if (imageError) {
            throw new Error(
                "讀取商品圖片失敗：" + imageError.message
            );
        }

        // 2. 刪除商品

        const {
            data: deletedProduct,
            error
        } = await supabase
            .from("products")
            .delete()
            .eq("id", id)
            .select("id")
            .single();

        if (error || !deletedProduct) {
            throw new Error(
                "刪除商品失敗：" +
                (error?.message || "商品未刪除")
            );
        }

        // 3. 清理不再使用的 Storage 圖片

        const imageUrls =
            (images || []).map(img => img.image_url);

        const failed =
            await cleanupUnusedImages(imageUrls);

        // 4. 如果正在編輯該商品，重置表單

        if (editingId === id) {
            resetForm();
        }

        if (failed.length > 0) {
            alert(
                `商品已刪除，但有 ${failed.length} 張 Storage 圖片未能清理。`
            );
        }

        // 5. 重新載入商品列表

        await loadProducts();

    } catch (error) {
        console.error("deleteProduct error:", error);

        alert(error.message);

    } finally {
        isSavingProduct = false;
    }
};

// 重置商品表單

function resetForm() {

    deadlineEditProduct = null;
    renderShopOptions(currentShopId || "");

    document.getElementById("release_date").value = "";
    document.getElementById("name").value = "";
    document.getElementById("sort_order").value = 9999;
    document.getElementById("desc").value = "";

    document.getElementById(
        "preorder_type"
    ).value = "normal";

    document.getElementById(
        "display_status"
    ).value = "current";

    document.getElementById(
        "preorder_deadline"
    ).value = "";

    document.getElementById(
        "deposit_required"
    ).value = "false";

    document.getElementById("deposit_amount").value = 0;
    document.getElementById("preorder_note").value = "";
    document.getElementById("payment_method").value = "";

    document.getElementById(
        "second_payment_rule"
    ).value = "none";

    document.getElementById(
        "event_registration_enabled"
    ).value = "false";

    document.getElementById("shipping_method").value = "";
    document.getElementById("series_id").value = "";
    document.getElementById("is_active").value = "true";

    resetImageState();

    toggleDepositFields();
    toggleDepositAmount();

    variants = [];
editingId = null;

document.getElementById(
    "preorder_deadline_mode"
).value = "manual";

refreshDeadlineMode();

renderVariants();

    setFormMode(false);
}

// ========================================
// 12｜商品圖片管理
// ========================================

// 釋放暫存圖片網址

function releaseImagePreviews() {
    productImages.forEach(img => {
        if (img.previewUrl) {
            URL.revokeObjectURL(img.previewUrl);
        }
    });
}

// 清除圖片編輯暫存

function resetImageState() {
    releaseImagePreviews();

    productImages = [];
    deletedImageIds = [];

    document.getElementById("images").value = "";

    renderImages();
}

// 統一顯示圖片

function renderImages() {
    const preview =
        document.getElementById("preview");

    const count =
        document.getElementById("imageCount");

    if (!preview) return;

    preview.innerHTML = "";

    if (count) {
        count.textContent =
            `共 ${productImages.length} 張圖片`;
    }

    if (productImages.length === 0) {
        preview.innerHTML = `
            <div class="helper-text">
                目前尚未新增圖片
            </div>
        `;

        return;
    }

    productImages.forEach((img, index) => {
        const div = document.createElement("div");

        if (index === 0) {
            div.classList.add("image-card-cover");
        }

        div.innerHTML = `

            <div class="image-card-status">

                ${index === 0
                    ? "★ 商品封面"
                    : `第 ${index + 1} 張圖片`
                }

                ${img.dbId ? "" : "・新圖"}

            </div>

            <img src="${pvEscape(
                img.previewUrl || img.image_url
            )}">

            <input
                type="text"
                class="image-label-input"
                value="${pvEscape(img.image_label)}"
                placeholder="圖片名稱"
                oninput="updateImageLabel('${img.id}', this.value)">

            <div class="image-card-actions">

                <button
                    type="button"
                    onclick="moveImage('${img.id}', -1)"
                    ${index === 0 ? "disabled" : ""}
                    title="向左移動">
                    ←
                </button>

                <button
                    type="button"
                    onclick="moveImage('${img.id}', 1)"
                    ${index === productImages.length - 1
                        ? "disabled"
                        : ""
                    }
                    title="向右移動">
                    →
                </button>

                <button
                    type="button"
                    class="btn-danger"
                    onclick="deleteImage('${img.id}')">
                    刪除
                </button>

            </div>
        `;

        preview.appendChild(div);
    });
}

// 批次或單張追加圖片

window.previewImages = function () {
    const input =
        document.getElementById("images");

    if (isSavingProduct || isLoadingProductImages) {
        input.value = "";
        return;
    }

    const files = Array.from(input.files || []);

    for (const file of files) {
        if (!file.type.startsWith("image/")) {
            continue;
        }

        productImages.push({
            id: crypto.randomUUID(),
            dbId: null,
            file: file,
            image_url: "",
            previewUrl: URL.createObjectURL(file),

            image_label:
                `圖${numberToChinese(productImages.length + 1)}`
        });
    }

    // 清空選檔欄位，但保留陣列中的圖片

    input.value = "";

    renderImages();
};

// 更新圖片名稱

window.updateImageLabel = function (id, value) {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    const img = productImages.find(x => x.id === id);

    if (img) {
        img.image_label = value;
    }
};

// 單張刪除圖片

window.deleteImage = function (id) {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    const img = productImages.find(x => x.id === id);

    if (!img) return;

    // 舊圖片先記錄，儲存時才刪除

    if (img.dbId) {
        deletedImageIds.push(img.dbId);
    }

    // 尚未上傳的新圖片直接釋放預覽

    if (img.previewUrl) {
        URL.revokeObjectURL(img.previewUrl);
    }

    productImages = productImages.filter(
        x => x.id !== id
    );

    renderImages();
};

// 清空整組圖片

window.clearAllImages = function () {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    if (productImages.length === 0) {
        return;
    }

    if (!confirm(
        "確定清空全部圖片？儲存商品後才會生效。"
    )) {
        return;
    }

    productImages.forEach(img => {
        if (img.dbId) {
            deletedImageIds.push(img.dbId);
        }

        if (img.previewUrl) {
            URL.revokeObjectURL(img.previewUrl);
        }
    });

    productImages = [];

    document.getElementById("images").value = "";

    renderImages();
};

// 調整圖片排序

window.moveImage = function (id, direction) {
    if (isSavingProduct || isLoadingProductImages) {
        return;
    }

    const index = productImages.findIndex(
        x => x.id === id
    );

    if (index === -1) return;

    const targetIndex = index + direction;

    if (
        targetIndex < 0 ||
        targetIndex >= productImages.length
    ) {
        return;
    }

    const temp = productImages[index];

    productImages[index] =
        productImages[targetIndex];

    productImages[targetIndex] = temp;

    renderImages();
};

// 上傳單張新圖片

async function uploadSingleImage(file) {
    const fileExt = file.name.split(".").pop();

    const fileName =
        `products/${crypto.randomUUID()}.${fileExt}`;

    const { error } = await supabase.storage
        .from("product-images")
        .upload(fileName, file, {
            upsert: false
        });

    if (error) {
        throw new Error(
            "圖片上傳失敗：" + error.message
        );
    }

    const { data } = supabase.storage
        .from("product-images")
        .getPublicUrl(fileName);

    return data.publicUrl;
}

// ========================================
// 13｜初始化及事件綁定
// ========================================

async function init() {
    // 先綁定商城頁籤事件
// ========================================
// 官方商城批次操作事件
// ========================================

document.getElementById(
    "selectAllShopProducts"
).addEventListener("change", e => {

    selectAllShopProducts(e.target.checked);

});


document.getElementById(
    "clearShopSelectionBtn"
).addEventListener("click", () => {

    if (isBatchUpdating) return;

    selectedShopProductIds.clear();

    updateShopBatchToolbar();

});


document.getElementById(
    "batchPublishBtn"
).addEventListener("click", async () => {

    await updateShopProductsActive(

        [...selectedShopProductIds],

        true

    );

});


document.getElementById(
    "batchUnpublishBtn"
).addEventListener("click", async () => {

    await updateShopProductsActive(

        [...selectedShopProductIds],

        false

    );

});


document.getElementById(
    "searchSourceStatus"
).addEventListener("change", () => {

    if (!isBatchUpdating) {

        loadProducts();

    }

});
    document.querySelectorAll(".pv-tab")
        .forEach(btn => {
            btn.addEventListener("click", () => {
                switchManagementMode(btn.dataset.mode);
            });
        });

    // 返回商城列表

    document.getElementById("backToShopsBtn")
        .addEventListener("click", () => {
            switchManagementMode("shops");
        });

    // 新增商城

    document.getElementById("addShopBtn")
        .addEventListener("click", () => {
            editShop();
        });

    // 初始化表單

    setFormMode(false);

    toggleDepositFields();
    toggleDepositAmount();

    // 關鍵字搜尋

    document.getElementById("searchKeyword")
        ?.addEventListener("keydown", e => {
            if (e.key === "Enter") {
                loadProducts();
            }
        });

    // 系列篩選

    document.getElementById("searchSeries")
        ?.addEventListener("change", loadProducts);

    // 商品狀態篩選

    document.getElementById("searchStatus")
        ?.addEventListener("change", loadProducts);

    // 最後才載入資料

    await loadShops();
    await loadSeriesOptions();
    await loadSearchSeriesOptions();
    await loadProducts();
}

// ========================================
// 啟動商品管理系統
// ========================================

init();

// ========================================
// 預覽官方商城
// ========================================

window.previewShop = function(shopId){

  const shop = shops.find(
    item => item.id === shopId
  )

  if(!shop){

    alert("找不到商城資料")

    return

  }

  const url =
    "shop.html?brand=" +
    encodeURIComponent(shop.slug) +
    "&preview=1"

  window.open(
    url,
    "_blank",
    "noopener,noreferrer"
  )

}