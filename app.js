// =====================================
// ELVANO BILLING — SUPABASE DATABASE
// Sesi, tarif, dan transaksi tersimpan di Supabase.
// localStorage tidak lagi menjadi sumber data billing.
// =====================================

const ROUNDING_MINUTES = 15;
let supabaseClient = null;
let isAdmin = false;
let units = [];
let sessions = {};
let history = [];
let pendingUnit = null;
let pendingMember = null;
let qrScanner = null;
let realtimeChannel = null;
let refreshInProgress = false;

const rupiah = value => new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR", maximumFractionDigits: 0
}).format(Number(value || 0));

const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

function formatTime(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds].map(n => String(n).padStart(2, "0")).join(":");
}

function calculateBill(startTime, rate) {
    const elapsed = Math.max(0, Date.now() - startTime);
    const roundedIntervals = elapsed > 0 ? Math.max(1, Math.ceil(elapsed / (ROUNDING_MINUTES * 60000))) : 0;
    return {
        elapsed,
        roundedIntervals,
        amount: roundedIntervals * (Number(rate) / 4)
    };
}

function setAuthMessage(message, isError = false) {
    const element = document.getElementById("auth-message");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("error", isError);
}

function setAdminStatus(admin, email = "") {
    isAdmin = admin;
    const status = document.getElementById("admin-status");
    if (status) {
        status.innerHTML = '<span class="status-dot"></span>' + (admin ? "ADMIN TERVERIFIKASI" : "BELUM LOGIN");
        status.title = email;
    }
    const login = document.getElementById("admin-login-button");
    const logout = document.getElementById("admin-logout-button");
    if (login) login.hidden = admin;
    if (logout) logout.hidden = !admin;
    renderUnits();
}

function unitLabel(unitId) {
    return String(unitId || "").replace(/^PS(\d+)$/, "PS $1");
}

function getSessionStart(session) {
    return new Date(session.started_at).getTime();
}

async function loadBillingData() {
    if (!supabaseClient || !isAdmin || refreshInProgress) return;
    refreshInProgress = true;
    try {
        const [unitResult, sessionResult, historyResult] = await Promise.all([
            supabaseClient.from("billing_units").select("*").eq("is_active", true).order("sort_order"),
            supabaseClient.from("billing_sessions").select("*").eq("status", "active"),
            supabaseClient.from("billing_transactions").select("*").order("created_at", { ascending: false }).limit(100)
        ]);
        if (unitResult.error) throw unitResult.error;
        if (sessionResult.error) throw sessionResult.error;
        if (historyResult.error) throw historyResult.error;

        units = unitResult.data || [];
        sessions = {};
        (sessionResult.data || []).forEach(row => { sessions[row.unit_id] = row; });
        history = historyResult.data || [];

        const defaultRate = units.find(unit => unit.unit_type === "PS3")?.hourly_rate || 5000;
        document.getElementById("default-rate").value = Number(defaultRate);
        document.getElementById("rounding").value = String(ROUNDING_MINUTES);
        document.getElementById("total-unit").textContent = units.length;
        renderUnits();
        renderHistory();
        updateDashboard();
    } catch (error) {
        setAuthMessage("Gagal memuat data billing: " + error.message, true);
    } finally {
        refreshInProgress = false;
    }
}

function subscribeBillingRealtime() {
    if (!supabaseClient || !isAdmin) return;
    if (realtimeChannel) supabaseClient.removeChannel(realtimeChannel);
    realtimeChannel = supabaseClient.channel("elvano-billing-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "billing_units" }, loadBillingData)
        .on("postgres_changes", { event: "*", schema: "public", table: "billing_sessions" }, loadBillingData)
        .on("postgres_changes", { event: "*", schema: "public", table: "billing_transactions" }, loadBillingData)
        .subscribe();
}

async function startSession(unitId) {
    if (!isAdmin) return alert("Login admin terlebih dahulu.");
    if (sessions[unitId]) return alert("Unit sedang digunakan.");
    pendingUnit = unitId;
    pendingMember = null;
    document.getElementById("qr-modal").hidden = false;
    document.getElementById("manual-qr-token").value = "";
    document.getElementById("qr-message").textContent = "Scan QR member, masukkan token, atau lanjut tanpa member.";
    startQrCamera();
}

async function startQrCamera() {
    if (!window.Html5Qrcode) {
        document.getElementById("qr-message").textContent = "Kamera QR tidak tersedia. Masukkan token manual atau lanjut tanpa member.";
        return;
    }
    try {
        qrScanner = new Html5Qrcode("qr-reader");
        await qrScanner.start({ facingMode: "environment" },
            { fps: 10, qrbox: { width: 220, height: 220 } },
            decodedText => { stopQrCamera(); lookupMember(decodedText); }, () => {});
    } catch (_) {
        document.getElementById("qr-message").textContent = "Kamera tidak dapat dibuka. Izinkan akses kamera atau masukkan token QR.";
    }
}

async function stopQrCamera() {
    if (!qrScanner) return;
    try { if (qrScanner.isScanning) await qrScanner.stop(); } catch (_) {}
    try { await qrScanner.clear(); } catch (_) {}
    qrScanner = null;
}

async function closeQrModal() {
    await stopQrCamera();
    document.getElementById("qr-modal").hidden = true;
}

async function lookupMember(token) {
    const message = document.getElementById("qr-message");
    message.textContent = "Memeriksa QR member...";
    const { data, error } = await supabaseClient.rpc("lookup_elvano_member_by_qr", {
        p_qr_token: String(token).trim()
    });
    if (error) {
        message.textContent = "QR gagal diverifikasi: " + error.message;
        return;
    }
    const member = Array.isArray(data) ? data[0] : data;
    if (!member) {
        message.textContent = "Member tidak ditemukan. Periksa QR atau lanjut tanpa member.";
        return;
    }
    pendingMember = {
        userId: member.member_user_id,
        memberId: member.member_id,
        name: member.full_name
    };
    const unit = pendingUnit;
    await closeQrModal();
    await createRentalSession(unit, pendingMember);
}

async function createRentalSession(unitId, member = null) {
    if (!unitId || !isAdmin) return;
    const customer = prompt("Nama pelanggan:", member?.name || "");
    if (customer === null) return;
    const customerName = customer.trim();
    if (!customerName) return alert("Nama pelanggan harus diisi.");

    const button = document.querySelector('[data-start="' + unitId + '"]');
    if (button) button.disabled = true;
    const { data, error } = await supabaseClient.rpc("billing_start_session", {
        p_unit_id: unitId,
        p_customer_name: customerName,
        p_member_user_id: member?.userId || null
    });
    if (error) {
        alert("Gagal memulai rental: " + error.message);
        if (button) button.disabled = false;
        return;
    }
    await loadBillingData();
}

async function stopSession(unitId) {
    if (!isAdmin) return alert("Login admin terlebih dahulu.");
    const session = sessions[unitId];
    if (!session) return;
    const result = calculateBill(getSessionStart(session), session.hourly_rate);
    const actualMinutes = Math.floor(result.elapsed / 60000);
    const billedMinutes = Math.max(15, Math.ceil(result.elapsed / 900000) * 15);
    const memberLabel = session.member_user_id ? "\nMember terhubung" : "";
    const confirmed = confirm(
        "SELESAI RENTAL " + unitLabel(unitId) +
        "\n\nPelanggan: " + (session.customer_name || "-") +
        "\nDurasi aktual: " + actualMinutes + " menit" +
        "\nPerkiraan tagihan: " + billedMinutes + " menit" +
        "\nTotal: " + rupiah(result.amount) + memberLabel +
        "\n\nAkhiri sesi rental?"
    );
    if (!confirmed) return;

    const { data: transactionId, error } = await supabaseClient.rpc("billing_stop_session", {
        p_session_id: session.id
    });
    if (error) {
        alert("Gagal mengakhiri rental: " + error.message);
        return;
    }
    await loadBillingData();
    const transaction = history.find(item => item.id === transactionId);
    if (transaction?.member_user_id) {
        const credited = await awardPointsForTransaction(transaction);
        await loadBillingData();
        alert("Rental selesai. Total: " + rupiah(transaction.amount) +
            (credited ? "\nPoin member berhasil ditambahkan." : "\nPoin belum terkirim. Coba kirim ulang dari riwayat."));
    } else {
        alert("Rental selesai. Total: " + rupiah(transaction?.amount ?? result.amount));
    }
}

async function awardPointsForTransaction(transaction) {
    if (!supabaseClient || !transaction?.member_user_id) return false;
    const { data: existing, error: lookupError } = await supabaseClient.from("reward_point_events")
        .select("id").eq("source_key", transaction.id).maybeSingle();
    if (!lookupError && existing?.id) return true;

    const unit = units.find(item => item.unit_id === transaction.unit_id);
    const unitType = unit?.unit_type || "PS3";
    const durationMinutes = Number(transaction.duration_minutes || 0);
    const { error } = await supabaseClient.rpc("award_elvano_points", {
        p_member_user_id: transaction.member_user_id,
        p_source_key: transaction.id,
        p_unit_type: unitType,
        p_duration_minutes: durationMinutes
    });
    if (error) {
        console.error("Pemberian poin gagal:", error);
        return false;
    }
    return true;
}

async function retryPointAward(transactionId) {
    const transaction = history.find(item => item.id === transactionId);
    if (!transaction) return;
    const ok = await awardPointsForTransaction(transaction);
    alert(ok ? "Poin berhasil diproses." : "Poin belum berhasil dikirim. Periksa koneksi dan coba lagi.");
}

function renderUnits() {
    const container = document.getElementById("unit-list");
    if (!container) return;
    container.innerHTML = "";
    units.forEach(unit => {
        const session = sessions[unit.unit_id];
        const card = document.createElement("div");
        card.className = session ? "unit-card active" : "unit-card";
        const startedAt = session ? getSessionStart(session) : 0;
        const number = String(unit.unit_id).replace("PS", "");
        card.innerHTML =
            '<div class="unit-top"><div class="unit-name">' + escapeHTML(unitLabel(unit.unit_id)) + '</div>' +
            '<div class="unit-status ' + (session ? "busy" : "") + '">' + (session ? "DIGUNAKAN" : "TERSEDIA") + '</div></div>' +
            '<div class="unit-time" id="timer-' + escapeHTML(number) + '">' +
            (session ? formatTime(Date.now() - startedAt) : "00:00:00") + '</div>' +
            '<div class="unit-info" id="info-' + escapeHTML(number) + '">' +
            (session ? "Pelanggan: " + escapeHTML(session.customer_name || "-") : escapeHTML(unit.unit_type) + " · " + rupiah(unit.hourly_rate) + "/jam") +
            '</div><div class="unit-actions">' +
            (session
                ? '<button class="btn-stop" data-stop="' + escapeHTML(unit.unit_id) + '"' + (!isAdmin ? " disabled" : "") + '>SELESAI</button>'
                : '<button class="btn-start" data-start="' + escapeHTML(unit.unit_id) + '"' + (!isAdmin ? " disabled" : "") + '>MULAI RENTAL</button>') +
            '</div>';
        container.appendChild(card);
    });
    container.querySelectorAll("[data-start]").forEach(button =>
        button.addEventListener("click", () => startSession(button.dataset.start)));
    container.querySelectorAll("[data-stop]").forEach(button =>
        button.addEventListener("click", () => stopSession(button.dataset.stop)));
}

function updateTimers() {
    units.forEach(unit => {
        const session = sessions[unit.unit_id];
        if (!session) return;
        const number = String(unit.unit_id).replace("PS", "");
        const timer = document.getElementById("timer-" + number);
        const info = document.getElementById("info-" + number);
        if (!timer) return;
        const result = calculateBill(getSessionStart(session), session.hourly_rate);
        timer.textContent = formatTime(result.elapsed);
        if (info) info.textContent = "Pelanggan: " + (session.customer_name || "-") + " · Tagihan: " + rupiah(result.amount);
    });
}

function updateDashboard() {
    document.getElementById("total-unit").textContent = units.length;
    document.getElementById("active-unit").textContent = Object.keys(sessions).length;
    const today = new Date().toLocaleDateString("en-CA");
    const income = history.filter(item => {
        const date = new Date(item.ended_at || item.created_at).toLocaleDateString("en-CA");
        return date === today;
    }).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    document.getElementById("daily-income").textContent = rupiah(income);
}

function renderHistory() {
    const container = document.getElementById("history-list");
    if (!container) return;
    if (!history.length) {
        container.innerHTML = '<p class="empty-state">Belum ada transaksi.</p>';
        return;
    }
    container.innerHTML = history.slice(0, 20).map(item => {
        const member = Boolean(item.member_user_id);
        return '<div style="padding:12px 0;border-bottom:1px solid #263246">' +
            '<strong>' + escapeHTML(item.customer_name || "Pelanggan") + '</strong>' +
            '<div style="margin-top:5px;color:#8995a8;font-size:11px">' +
            escapeHTML(unitLabel(item.unit_id)) + ' | ' + Number(item.billed_minutes || 0) + ' menit ditagihkan</div>' +
            '<div style="margin-top:6px;color:#a5f52b;font-weight:bold">' + rupiah(item.amount) + '</div>' +
            '<div style="margin-top:5px;font-size:11px;color:#8995a8">' +
            (member ? "Member terhubung · poin diproses saat transaksi selesai" : "Non-member") + '</div>' +
            (member ? '<button class="btn-secondary" data-retry="' + escapeHTML(item.id) + '" type="button">KIRIM / CEK POIN</button>' : '') +
            '</div>';
    }).join("");
    container.querySelectorAll("[data-retry]").forEach(button =>
        button.addEventListener("click", () => retryPointAward(button.dataset.retry)));
}

async function saveSettings() {
    if (!isAdmin) return alert("Login admin terlebih dahulu.");
    const rate = Number(document.getElementById("default-rate").value);
    if (!Number.isFinite(rate) || rate <= 0) return alert("Masukkan tarif yang benar.");
    const { error } = await supabaseClient.from("billing_units")
        .update({ hourly_rate: rate, updated_at: new Date().toISOString() })
        .in("unit_id", ["PS1", "PS2", "PS3", "PS4"]);
    if (error) {
        alert("Gagal menyimpan tarif: " + error.message);
        return;
    }
    await loadBillingData();
    alert("Tarif PS3 berhasil diperbarui. Tarif PS4 dan Steam Deck tetap.");
}

async function verifyAdminSession() {
    if (!supabaseClient) return;
    const { data: { user }, error } = await supabaseClient.auth.getUser();
    if (error || !user) {
        setAdminStatus(false);
        if (realtimeChannel) {
            await supabaseClient.removeChannel(realtimeChannel);
            realtimeChannel = null;
        }
        units = []; sessions = {}; history = [];
        renderUnits(); renderHistory(); updateDashboard();
        return;
    }
    const { data: admin, error: roleError } = await supabaseClient.rpc("elvano_is_admin");
    if (roleError || admin !== true) {
        setAdminStatus(false);
        setAuthMessage(roleError ? "Pemeriksaan admin gagal: " + roleError.message : "Akun ini belum terdaftar sebagai admin Elvano.", true);
        return;
    }
    setAdminStatus(true, user.email || "");
    setAuthMessage("Admin terverifikasi. Data billing tersinkron dengan Supabase.");
    await loadBillingData();
    subscribeBillingRealtime();
}

async function initializeSupabase() {
    const config = window.ELVANO_SUPABASE_CONFIG;
    if (!config || !window.supabase || !config.url || !config.anonKey) {
        setAuthMessage("Konfigurasi Supabase belum tersedia. Periksa supabase-config.js.", true);
        return;
    }
    supabaseClient = window.supabase.createClient(config.url, config.anonKey);
    document.getElementById("admin-login-form").addEventListener("submit", async event => {
        event.preventDefault();
        const button = document.getElementById("admin-login-button");
        button.disabled = true;
        button.textContent = "MEMERIKSA...";
        const email = document.getElementById("admin-email").value.trim();
        const password = document.getElementById("admin-password").value;
        try {
            const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) throw error;
            await verifyAdminSession();
        } catch (error) {
            setAdminStatus(false);
            setAuthMessage("Login gagal: " + error.message, true);
        } finally {
            button.disabled = false;
            button.textContent = "LOGIN & VERIFIKASI";
        }
    });
    document.getElementById("admin-logout-button").addEventListener("click", async () => {
        const { error } = await supabaseClient.auth.signOut();
        if (error) return setAuthMessage("Logout gagal: " + error.message, true);
        setAdminStatus(false);
        setAuthMessage("Anda sudah logout.");
    });
    document.getElementById("save-settings").addEventListener("click", saveSettings);
    document.getElementById("manual-qr-submit").addEventListener("click", () => {
        const token = document.getElementById("manual-qr-token").value.trim();
        if (token) { stopQrCamera(); lookupMember(token); }
    });
    document.getElementById("skip-member").addEventListener("click", async () => {
        const unit = pendingUnit;
        await closeQrModal();
        await createRentalSession(unit, null);
    });
    document.getElementById("cancel-rental").addEventListener("click", closeQrModal);
    supabaseClient.auth.onAuthStateChange(() => {
        setTimeout(verifyAdminSession, 0);
    });
    await verifyAdminSession();
}

document.addEventListener("DOMContentLoaded", () => {
    renderUnits();
    renderHistory();
    updateDashboard();
    setInterval(updateTimers, 1000);
    initializeSupabase();
});

if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(error => console.error("Service Worker gagal:", error));
    });
}
