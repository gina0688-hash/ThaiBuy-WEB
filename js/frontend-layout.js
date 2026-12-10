/* =========================================
   ThaiBuy 前台共用品牌版型 V2
   Header / Footer
   ========================================= */

(function () {

  const header = document.getElementById("site-header");
  const footer = document.getElementById("site-footer");

  const currentPage =
    window.location.pathname.split("/").pop();

  const navigation = [
    ["index.html", "商品頁"],
    ["order-query.html", "訂單查詢"],
    ["notice.html", "購物須知"],
    ["tracking.html", "貨態狀況"],
    ["shipping.html", "運送須知"],
    ["contact.html", "聯繫方式"],
    ["shipping-711.html", "賣貨便"],
    ["news.html", "最新活動"]
  ];

const shopPages = [
  "",
  "index.html",
  "index-v2.html",
  "product-detail.html",
  "product-detail-v2.html"
];

function isActive(page) {

  if (page === "index.html") {
    return shopPages.includes(currentPage);
  }

  if (page === "order-query.html") {
    return (
      currentPage === "order-query.html" ||
      currentPage === "order-query-v2.html"
    );
  }

  return currentPage === page;

}

  /* =========================
     Header
     ========================= */

  if (header) {

    header.innerHTML = `
      <header class="tb-header">

        <div class="tb-announcement">
          A little joy from Thailand.
          <span>來自泰國的小小快樂</span>
        </div>

        <div class="tb-header-inner">

          <div class="tb-masthead">

            <div class="tb-header-left">
<img src="../mascot.png"
     class="tb-brand-logo"
     alt="ThaiBuy">

              <div class="tb-edition">
                THAILAND<br>
                SELECT SHOP

                <svg viewBox="0 0 90 22"
                     aria-hidden="true">
                  <path
                    d="M1 14 Q15 3 30 14 T60 14 T89 12"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"/>
                </svg>
              </div>
            </div>

            <a href="./index.html"
   class="tb-wordmark">

              <span class="tb-wordmark-top">
                GOOD THINGS CLUB
              </span>

              <span class="tb-wordmark-title">
                Thai Buy.
              </span>

              <svg class="tb-brand-line"
                   viewBox="0 0 200 10"
                   aria-hidden="true">
                <path
                  d="M1 2 Q100 15 199 2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.2"/>
              </svg>

              <span class="tb-wordmark-subtitle">
                泰國代購・日常選物
              </span>

            </a>

            <div class="tb-header-tools"
                 id="tbHeaderTools">
            </div>

          </div>

          <nav class="tb-navigation"
               aria-label="網站導覽">

            ${navigation.map(([page, label]) => `
              <a href="./${page}"
                 class="tb-nav-link
                   ${isActive(page) ? "active" : ""}"
                 ${isActive(page)
                   ? 'aria-current="page"'
                   : ""}>
                ${label}
              </a>
            `).join("")}

          </nav>

        </div>

      </header>
    `;

    /* 保留原本購物車及事件 */
    const cartIcon = document.getElementById("cartIcon");
    const tools = document.getElementById("tbHeaderTools");

    if (cartIcon && tools) {

      const count = document.getElementById("cartCount");

      tools.appendChild(cartIcon);

      cartIcon.innerHTML = `
        <svg viewBox="0 0 24 24"
             width="24" height="24"
             fill="none"
             stroke="currentColor"
             stroke-width="1.5"
             stroke-linecap="round"
             stroke-linejoin="round"
             aria-hidden="true">

          <path d="M5 7h14l1 14H4L5 7Z"/>
          <path d="M9 9V5a3 3 0 0 1 6 0v4"/>

        </svg>
        <span class="tb-cart-label">購物袋</span>
      `;

      if (count) {
        cartIcon.appendChild(count);
      } else {
        cartIcon.insertAdjacentHTML(
          "beforeend",
          '<span id="cartCount">0</span>'
        );
      }

      cartIcon.setAttribute("role", "button");
      cartIcon.setAttribute("tabindex", "0");
      cartIcon.setAttribute("aria-label", "開啟購物車");

      cartIcon.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          cartIcon.click();
        }
      });
    }
  }

  /* =========================
     Footer
     ========================= */

  if (footer) {

    footer.innerHTML = `
      <footer class="tb-footer">

        <div class="tb-checkerboard"
             aria-hidden="true"></div>

        <div class="tb-footer-inner">

          <div class="tb-footer-main">

            <div class="tb-footer-brand">

              <div class="tb-footer-title">
                Thai Buy.
              </div>

              <div class="tb-footer-tagline">
                LITTLE THINGS, BIG JOY.
              </div>

              <p class="tb-footer-description">
                把泰國的美好，帶進你的日常。
              </p>

              <div class="tb-footer-subtitle">
                泰國代購・日常選物
              </div>

            </div>

            <!-- ThaiBuy 專屬品牌印章 -->
            <div class="tb-brand-stamp">

              <svg viewBox="0 0 180 180"
                   role="img"
                   aria-label="ThaiBuy 品牌印章">

                <defs>

                  <path id="tb-stamp-top"
                    d="M-59 0 A59 59 0 0 1 59 0"/>

                  <path id="tb-stamp-bottom"
                    d="M-60 0 A60 60 0 0 0 60 0"/>

                </defs>

                <g transform="translate(90 90)">

                  <circle r="77"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"/>

                  <circle r="70"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="0.8"
                          stroke-dasharray="2 3"/>

                  <text font-size="11"
                        letter-spacing="2.5"
                        fill="currentColor">
                    <textPath href="#tb-stamp-top"
                              startOffset="50%"
                              text-anchor="middle">
                      THAI BUY SELECT
                    </textPath>
                  </text>

                  <text x="0" y="-14"
                        text-anchor="middle"
                        font-size="13"
                        fill="currentColor">✦</text>

                  <text x="0" y="10"
                        text-anchor="middle"
                        font-family="Georgia, serif"
                        font-size="27"
                        font-weight="bold"
                        font-style="italic"
                        fill="currentColor">With love.</text>

                  <text x="0" y="28"
                        text-anchor="middle"
                        font-size="8"
                        letter-spacing="1.5"
                        fill="currentColor">
                    FROM THAILAND
                  </text>

                  <text font-size="9"
                        letter-spacing="1.2"
                        fill="currentColor">
                    <textPath href="#tb-stamp-bottom"
                              startOffset="50%"
                              text-anchor="middle">
                      LITTLE THINGS · BIG JOY
                    </textPath>
                  </text>

                </g>

              </svg>

            </div>

          </div>

          <div class="tb-footer-contact">

            <div class="tb-footer-nav">
              <a href="./notice.html">購物須知</a>
              <a href="./shipping.html">運送須知</a>
              <a href="./order-query.html">訂單查詢</a>
              <a href="./contact.html">聯繫方式</a>
            </div>

            <div class="tb-footer-email">
              客服信箱：
              <a href="mailto:thaibuyyy@gmail.com">
                thaibuyyy@gmail.com
              </a>
            </div>

          </div>

          <div class="tb-footer-bottom">

            <div>
              <div class="tb-footer-company">
                泰百企業社｜統一編號：61423049
              </div>

              <div class="tb-footer-copyright">
                © ThaiBuy 版權所有
              </div>
            </div>

            <div class="tb-footer-signature">
              Made with love ♡
            </div>

          </div>

        </div>

      </footer>
    `;
  }

})();