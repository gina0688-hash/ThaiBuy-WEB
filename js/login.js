import { supabase } from "./supabase.js"

const ADMIN_IDS = new Set([
  "6dfc15fc-dacc-4515-ae56-49a8722fe534",
  "fa754f11-9a7e-4ced-8cbb-da30f01292e0"
])

let isLoggingIn = false

const loginForm = document.getElementById("loginForm")
const loginBtn = document.getElementById("loginBtn")
const passwordInput = document.getElementById("password")
const togglePassword = document.getElementById("togglePassword")


// ========================================
// 顯示 / 隱藏密碼
// ========================================

togglePassword.addEventListener("click", () => {

  const isHidden = passwordInput.type === "password"

  passwordInput.type = isHidden ? "text" : "password"

  togglePassword.textContent =
    isHidden ? "隱藏" : "顯示"

  togglePassword.setAttribute(
    "aria-label",
    isHidden ? "隱藏密碼" : "顯示密碼"
  )

})


// ========================================
// 登入表單
// ========================================

loginForm.addEventListener("submit", async (event) => {

  event.preventDefault()

  await login()

})


// ========================================
// 登入功能
// ========================================

async function login(){

  if(isLoggingIn) return

  const email =
    document.getElementById("email").value.trim()

  const password = passwordInput.value

  if(!email){
    alert("請輸入 Email")
    return
  }

  if(!password){
    alert("請輸入密碼")
    return
  }

  isLoggingIn = true

  loginBtn.disabled = true
  loginBtn.textContent = "登入中..."

  try{

    const { data, error } =
      await supabase.auth.signInWithPassword({
        email,
        password
      })

    if(error || !data?.user){

      alert("登入失敗，請確認帳號密碼是否正確")

      return
    }


    // 管理員白名單驗證

    if(!ADMIN_IDS.has(data.user.id)){

      await supabase.auth.signOut()

      alert("此帳號沒有管理員權限")

      return
    }


    // 登入成功

    window.location.replace("admin-orders.html")

  }catch(error){

    console.error("登入失敗", error)

    alert("登入發生異常，請稍後再試")

  }finally{

    isLoggingIn = false

    loginBtn.disabled = false
    loginBtn.textContent = "登入管理後台 →"

  }

}