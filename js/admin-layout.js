/* =========================================
   ThaiBuy 後台共用品牌版型
   Header / Footer
   ========================================= */

(function () {

  const header = document.getElementById("admin-header");
  const footer = document.getElementById("admin-footer");

  const currentPage =
    window.location.pathname.split("/").pop();


  /* =====================================
     後台導覽選單
     ===================================== */

  const navigation = [

    ["admin-orders.html", "訂單管理"],
    ["admin-product-stats.html", "商品統計"],
    ["admin-products.html", "商品管理"],
    ["admin-smart-products.html", "智能上架"],
    ["admin-tracking.html", "貨態管理"],
    ["admin-711.html", "賣貨便管理"],
    ["admin-news.html", "活動管理"],
    ["admin-settlement.html", "帳務管理"],
    ["admin-card-purchases.html", "刷卡採購"],
    ["admin-returned-picking.html", "回台點貨"],
    ["admin-expenses.html", "內帳支出"],
    ["admin-wallet.html", "儲值金管理"],
    ["admin-711-income.html", "7-11收支"],
    ["admin-self-usage.html", "自用紀錄"]

  ];


  /* =====================================
     同類型頁面反白判斷
     ===================================== */

const pageAliases = {

  "admin-card-purchase-detail.html":
    "admin-card-purchases.html"

};

  const activePage =
    pageAliases[currentPage] || currentPage;


  function isActive(page) {

    return activePage === page;

  }


  /* =====================================
     共用 Header
     ===================================== */

  if (header) {

    header.innerHTML = `

      <header class="tba-header">

        <div class="tba-announcement">

          ThaiBuy Administration

          <span>・</span>

          Made with love ♡

        </div>


        <div class="tba-masthead">

          <div class="tba-brand">

            <img
              src="../mascot.png"
              class="tba-mascot"
              alt="ThaiBuy"
            >

            <div class="tba-wordmark">

              <div class="tba-wordmark-top">
                GOOD THINGS CLUB
              </div>

              <div class="tba-wordmark-title">
                Thai Buy.
              </div>

              <div class="tba-wordmark-subtitle">
                品牌營運・後台管理
              </div>

            </div>

          </div>


          <div class="tba-header-right">

            <div class="tba-workspace">
              ADMIN WORKSPACE
            </div>

            <a
              href="./index.html"
              class="tba-front-link"
              target="_blank"
              rel="noopener noreferrer"
            >

              返回前台 ↗

            </a>

          </div>

        </div>


        <nav
          class="tba-navigation"
          aria-label="後台導覽"
        >

          ${navigation.map(([page, label]) => `

            <a
              href="./${page}"
              class="tba-nav-link ${isActive(page) ? "active" : ""}"
              ${isActive(page)
                ? 'aria-current="page"'
                : ""}
            >

              ${label}

            </a>

          `).join("")}

        </nav>

      </header>

    `;

  }


  /* =====================================
     共用 Footer
     ===================================== */

  if (footer) {

    footer.innerHTML = `

      <footer class="tba-footer">

        <div
          class="tba-checkerboard"
          aria-hidden="true"
        ></div>


        <div class="tba-footer-inner">

          <div class="tba-footer-brand">

            <div class="tba-footer-title">
              Thai Buy.
            </div>

            <div class="tba-footer-tagline">
              LITTLE THINGS, BIG JOY.
            </div>

            <div class="tba-footer-company">
              泰百企業社｜統一編號：61423049
            </div>

          </div>


          <div class="tba-footer-right">

            <div class="tba-footer-signature">
              Made with love ♡
            </div>

            <div class="tba-footer-copyright">
              © ThaiBuy 版權所有
            </div>

            <div class="tba-footer-admin">
              ADMINISTRATION SYSTEM
            </div>

          </div>

        </div>

      </footer>

    `;

  }

})();