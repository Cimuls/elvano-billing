(() => {
  const config=window.ELVANO_SUPABASE_CONFIG;
  const notice=document.getElementById("auth-notice");
  const memberNotice=document.getElementById("member-notice");
  const authPanel=document.getElementById("auth-panel");
  const memberArea=document.getElementById("member-area");
  if(!config||!window.supabase){notice.textContent="Konfigurasi Supabase belum siap.";notice.classList.add("error");return;}
  const client=window.supabase.createClient(config.url,config.anonKey);
  const say=(message,error=false)=>{notice.textContent=message;notice.classList.toggle("error",error);};
  const showTab=(register)=>{document.getElementById("login-form").hidden=register;document.getElementById("register-form").hidden=!register;document.getElementById("show-login").classList.toggle("active",!register);document.getElementById("show-register").classList.toggle("active",register);};
  document.getElementById("show-login").addEventListener("click",()=>showTab(false));
  document.getElementById("show-register").addEventListener("click",()=>showTab(true));

  document.getElementById("register-form").addEventListener("submit",async e=>{
    e.preventDefault();const name=document.getElementById("register-name").value.trim();const email=document.getElementById("register-email").value.trim();const password=document.getElementById("register-password").value;
    if(name.length<2){say("Nama minimal 2 karakter.",true);return;}
    say("Membuat akun member...");
    const {data,error}=await client.auth.signUp({email,password,options:{data:{full_name:name},emailRedirectTo:location.origin+location.pathname}});
    if(error){say("Pendaftaran gagal: "+error.message,true);return;}
    if(data.session){say("Akun berhasil dibuat. Menyiapkan kartu member...");await loadMember();}
    else{say("Akun berhasil dibuat. Silakan cek email untuk konfirmasi, lalu login di halaman ini.");showTab(false);}
  });

  document.getElementById("login-form").addEventListener("submit",async e=>{
    e.preventDefault();say("Memeriksa akun...");
    const {error}=await client.auth.signInWithPassword({email:document.getElementById("login-email").value.trim(),password:document.getElementById("login-password").value});
    if(error){say("Login gagal: "+error.message,true);return;}await loadMember();
  });

  async function loadMember(){
    const {data:{user},error:userError}=await client.auth.getUser();
    if(userError||!user){authPanel.hidden=false;memberArea.hidden=true;return;}
    const {data:member,error}=await client.from("members").select("member_id,full_name,qr_token,total_points,available_points,level").eq("user_id",user.id).single();
    if(error){say("Akun aktif, tetapi data member belum tersedia: "+error.message,true);return;}
    authPanel.hidden=true;memberArea.hidden=false;
    const name=member.full_name||user.user_metadata?.full_name||"Member Elvano";
    document.getElementById("member-name").textContent="Halo, "+name;
    document.getElementById("card-name").textContent=name;
    document.getElementById("member-number").textContent=member.member_id||"ELV-MEMBER";
    document.getElementById("available-points").textContent=Number(member.available_points||0).toLocaleString("id-ID");
    document.getElementById("total-points").textContent=Number(member.total_points||0).toLocaleString("id-ID");
    document.getElementById("member-level").textContent=member.level||"Rookie";
    document.getElementById("member-level-card").textContent=(member.level||"Rookie").toUpperCase();
    const qr=document.getElementById("member-qr");qr.innerHTML="";
    if(member.qr_token&&window.QRCode){new QRCode(qr,{text:member.qr_token,width:116,height:116,colorDark:"#101010",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.M});}
    else{qr.textContent="QR belum tersedia";}
    memberNotice.textContent="Poin diperbarui setelah admin menyelesaikan transaksi rental yang memenuhi syarat.";
  }

  document.getElementById("logout-button").addEventListener("click",async()=>{await client.auth.signOut();memberArea.hidden=true;authPanel.hidden=false;say("Anda sudah logout.");});
  document.getElementById("download-card").addEventListener("click",async()=>{
    if(!window.html2canvas){memberNotice.textContent="Fitur unduh kartu belum tersedia. Periksa koneksi internet.";return;}
    try{const canvas=await html2canvas(document.getElementById("member-card"),{backgroundColor:null,scale:2});const link=document.createElement("a");link.download="ELVANO-MEMBER-CARD.png";link.href=canvas.toDataURL("image/png");link.click();}
    catch(err){memberNotice.textContent="Kartu gagal diunduh: "+err.message;}
  });
  client.auth.onAuthStateChange((_event,session)=>{if(session)setTimeout(loadMember,0);});
  loadMember();
})();