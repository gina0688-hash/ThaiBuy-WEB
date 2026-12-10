import { supabase } from "./supabase.js"

// 管理員白名單
const ADMIN_IDS = new Set([
  "6dfc15fc-dacc-4515-ae56-49a8722fe534",
  "fa754f11-9a7e-4ced-8cbb-da30f01292e0"
])

// 登入及管理員身分驗證
export async function loadAuth(){

  const { data, error } = await supabase.auth.getUser()

  if(error || !data?.user){
    alert("請先登入")
    location.href = "login.html"
    return null
  }

  if(!ADMIN_IDS.has(data.user.id)){
    await supabase.auth.signOut()
    alert("此帳號沒有管理員權限")
    location.href = "login.html"
    return null
  }

  return data.user
}

// 登出功能
export function bindLogout(){

  const btn = document.getElementById("logoutBtn")

  if(!btn) return

  btn.onclick = async function(){

    await supabase.auth.signOut()

    alert("已登出")

    location.href = "login.html"

  }
}