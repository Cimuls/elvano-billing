
// =====================================
// ELVANO BILLING V1.0
// BILLING ENGINE
// =====================================

const TOTAL_UNIT = 6;
const ROUNDING_MINUTES = 15;

let settings = JSON.parse(
    localStorage.getItem("elvano_settings")
) || {
    defaultRate: 5000
};

let sessions = JSON.parse(
    localStorage.getItem("elvano_sessions")
) || {};

let history = JSON.parse(
    localStorage.getItem("elvano_history")
) || [];

const rupiah = value =>
    new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0
    }).format(value);

function saveData() {
    localStorage.setItem(
        "elvano_settings",
        JSON.stringify(settings)
    );

    localStorage.setItem(
        "elvano_sessions",
        JSON.stringify(sessions)
    );

    localStorage.setItem(
        "elvano_history",
        JSON.stringify(history)
    );
}

// =====================================
// FORMAT WAKTU
// =====================================

function formatTime(milliseconds) {
    const totalSeconds = Math.floor(milliseconds / 1000);

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return [
        hours,
        minutes,
        seconds
    ].map(n => String(n).padStart(2, "0")).join(":");
}

// =====================================
// PERHITUNGAN TAGIHAN
// =====================================

function calculateBill(startTime, rate) {
    const elapsed = Math.max(0, Date.now() - startTime);

    const interval = ROUNDING_MINUTES * 60 * 1000;

    const roundedIntervals = Math.ceil(elapsed / interval);

    const amount = roundedIntervals * (rate / 4);

    return {
        elapsed,
        roundedIntervals,
        amount
    };
}

// =====================================
// MEMULAI RENTAL
// =====================================

let pendingUnit = null;
let qrScanner = null;

function startSession(unit) {
    if (sessions[unit]) return alert("Unit sedang digunakan!");
    pendingUnit = unit;
    const modal = document.getElementById("qr-modal");
    modal.hidden = false;
    document.getElementById("manual-qr-token").value = "";
    document.getElementById("qr-message").textContent = "Login sebagai admin untuk menghubungkan member. Bisa juga lanjut tanpa member.";
    startQrCamera();
}

async function startQrCamera() {
    if (!window.Html5Qrcode) {
        document.getElementById("qr-message").textContent = "Kamera QR tidak tersedia. Masukkan token secara manual atau lanjut tanpa member.";
        return;
    }
    try {
        qrScanner = new Html5Qrcode("qr-reader");
        await qrScanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } },
            decodedText => { stopQrCamera(); lookupMember(decodedText); },
            () => {});
    } catch (error) {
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
    if (!supabaseClient) {
        message.textContent = "Supabase belum siap. Login admin dahulu untuk menghubungkan member.";
        return;
    }
    message.textContent = "Memeriksa QR member...";
    const { data, error } = await supabaseClient.rpc("lookup_elvano_member_by_qr", { p_qr_token: String(token).trim() });
    if (error) { message.textContent = "QR gagal diverifikasi: " + error.message; return; }
    const member = Array.isArray(data) ? data[0] : data;
    if (!member) { message.textContent = "Member tidak ditemukan. Periksa QR atau lanjut tanpa member."; return; }
    await closeQrModal();
    createRentalSession(pendingUnit, { userId: member.member_user_id, memberId: member.member_id, name: member.full_name });
}

function createRentalSession(unit, member = null) {
    const customer = prompt("Nama pelanggan:", member?.name || "");
    if (customer === null) return;
    const customerName = customer.trim();
    if (!customerName) return alert("Nama pelanggan harus diisi.");
    const unitNo = Number(unit.replace("PS ", ""));
    const defaultRate = unitNo <= 4 ? 5000 : 7000;
    const rateInput = prompt("Tarif per jam untuk " + unit + ":", defaultRate);
    if (rateInput === null) return;
    const rate = Number(rateInput);
    if (!Number.isFinite(rate) || rate <= 0) return alert("Tarif harus berupa angka lebih dari nol.");
    sessions[unit] = {
        customer: customerName, rate, startTime: Date.now(),
        memberUserId: member?.userId || null,
        memberId: member?.memberId || null
    };
    saveData(); renderUnits(); updateDashboard();
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("manual-qr-submit").addEventListener("click", () => {
        const token = document.getElementById("manual-qr-token").value.trim();
        if (token) { stopQrCamera(); lookupMember(token); }
    });
    document.getElementById("skip-member").addEventListener("click", async () => {
        const unit = pendingUnit; await closeQrModal(); createRentalSession(unit);
    });
    document.getElementById("cancel-rental").addEventListener("click", closeQrModal);
});

// =====================================
// MENGAKHIRI RENTAL
// =====================================

async function stopSession(unit) {
    const session = sessions[unit];
    if (!session) return;
    const result = calculateBill(session.startTime, session.rate);
    const minutes = Math.floor(result.elapsed / 60000);
    const confirmStop = confirm(
        "SELESAI RENTAL " + unit +
        "\n\nPelanggan: " + session.customer +
        "\nDurasi aktual: " + minutes + " menit" +
        "\nDurasi tagihan: " + (result.roundedIntervals * 15) + " menit" +
        "\nTotal: " + rupiah(result.amount) +
        (session.memberId ? "\nMember: " + session.memberId : "") +
        "\n\nAkhiri sesi rental?"
    );
    if (!confirmStop) return;

    const transaction = {
        id: "ELV-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
        unit, customer: session.customer, rate: session.rate,
        startTime: session.startTime, endTime: Date.now(),
        duration: result.elapsed, roundedIntervals: result.roundedIntervals,
        amount: result.amount, memberUserId: session.memberUserId || null,
        memberId: session.memberId || null,
        pointStatus: session.memberUserId ? "pending" : "not_member"
    };
    history.unshift(transaction);
    delete sessions[unit];
    saveData(); renderUnits(); renderHistory(); updateDashboard();

    if (transaction.memberUserId) {
        const credited = await awardPointsForTransaction(transaction);
        alert("Rental selesai! Total: " + rupiah(result.amount) +
            (credited ? "\nPoin member berhasil ditambahkan." :
            "\nPoin belum terkirim. Gunakan tombol KIRIM ULANG POIN pada riwayat."));
    } else {
        alert("Rental selesai! Total: " + rupiah(result.amount));
    }
}

function getUnitType(unit) {
    const number = Number(String(unit).replace("PS ", ""));
    if (number >= 1 && number <= 4) return "PS3";
    if (number === 5) return "PS4";
    if (number === 6) return "STEAM_DECK";
    return null;
}

async function awardPointsForTransaction(transaction) {
    if (!supabaseClient || !transaction.memberUserId) return false;
    const existing = await supabaseClient.from("reward_point_events")
        .select("id").eq("source_key", transaction.id).maybeSingle();
    if (existing.data?.id) {
        transaction.pointStatus = "credited";
        saveData(); renderHistory(); return true;
    }
    const unitType = getUnitType(transaction.unit);
    const durationMinutes = Math.round((transaction.duration / 60000) * 100) / 100;
    const { error } = await supabaseClient.rpc("award_elvano_points", {
        p_member_user_id: transaction.memberUserId,
        p_source_key: transaction.id,
        p_unit_type: unitType,
        p_duration_minutes: durationMinutes
    });
    if (error) {
        transaction.pointStatus = "pending";
        transaction.pointError = error.message;
        saveData(); renderHistory();
        return false;
    }
    transaction.pointStatus = "credited";
    transaction.pointError = null;
    saveData(); renderHistory();
    return true;
}

async function retryPointAward(transactionId) {
    const transaction = history.find(item => item.id === transactionId);
    if (!transaction) return;
    const ok = await awardPointsForTransaction(transaction);
    alert(ok ? "Poin berhasil dipastikan masuk." : "Belum berhasil: " + (transaction.pointError || "Periksa koneksi dan login admin."));
}

// =====================================
// TAMPILAN UNIT
// =====================================

function renderUnits() {
    const container = document.getElementById("unit-list");

    container.innerHTML = "";

    for (let i = 1; i <= TOTAL_UNIT; i++) {
        const unit = "PS " + i;
        const session = sessions[unit];

        const card = document.createElement("div");

        card.className = session
            ? "unit-card active"
            : "unit-card";

        card.innerHTML = `
            <div class="unit-top">
                <div class="unit-name">${unit}</div>

                <div class="unit-status ${
                    session ? "busy" : ""
                }">
                    ${session ? "DIGUNAKAN" : "TERSEDIA"}
                </div>
            </div>

            <div class="unit-time" id="timer-${i}">
                ${session
                    ? formatTime(Date.now() - session.startTime)
                    : "00:00:00"}
            </div>

            <div class="unit-info" id="info-${i}">
                ${session
                    ? "Pelanggan: " + escapeHTML(session.customer)
                    : "Siap menerima pelanggan"}
            </div>

            <div class="unit-actions">
                ${
                    session
                    ? `<button class="btn-stop" data-stop="${i}">
                        SELESAI
                       </button>`
                    : `<button class="btn-start" data-start="${i}">
                        MULAI RENTAL
                       </button>`
                }
            </div>
        `;

        container.appendChild(card);
    }

    container.querySelectorAll("[data-start]").forEach(button => {
        button.addEventListener("click", () => {
            startSession("PS " + button.dataset.start);
        });
    });

    container.querySelectorAll("[data-stop]").forEach(button => {
        button.addEventListener("click", () => {
            stopSession("PS " + button.dataset.stop);
        });
    });
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// =====================================
// UPDATE TIMER
// =====================================

function updateTimers() {
    for (let i = 1; i <= TOTAL_UNIT; i++) {
        const session = sessions["PS " + i];

        const timer = document.getElementById("timer-" + i);
        const info = document.getElementById("info-" + i);

        if (!session || !timer) continue;

        const result = calculateBill(
            session.startTime,
            session.rate
        );

        timer.textContent = formatTime(result.elapsed);

        if (info) {
            info.textContent =
                "Tagihan sementara: " + rupiah(result.amount);
        }
    }
}

// =====================================
// DASHBOARD
// =====================================

function updateDashboard() {
    const active = Object.keys(sessions).length;

    document.getElementById("total-unit").textContent =
        TOTAL_UNIT;

    document.getElementById("active-unit").textContent =
        active;

    const today = new Date().toDateString();

    const income = history
        .filter(item =>
            new Date(item.endTime).toDateString() === today
        )
        .reduce((total, item) => total + item.amount, 0);

    document.getElementById("daily-income").textContent =
        rupiah(income);
}

// =====================================
// RIWAYAT TRANSAKSI
// =====================================

function renderHistory() {
    const container = document.getElementById("history-list");

    if (history.length === 0) {
        container.innerHTML =
            '<p class="empty-state">Belum ada transaksi.</p>';
        return;
    }

    container.innerHTML = history
        .slice(0, 20)
        .map(item => `
            <div style="
                padding:12px 0;
                border-bottom:1px solid #263246;
            ">
                <strong>${escapeHTML(item.customer)}</strong>
                <div style="margin-top:5px;color:#8995a8;font-size:11px">
                    ${escapeHTML(item.unit)}
                    | ${formatTime(item.duration)}
                </div>
                <div style="margin-top:6px;color:#a5f52b;font-weight:bold">${rupiah(item.amount)}</div>
                <div style="margin-top:5px;font-size:11px;color:#8995a8">
                    ${item.memberId ? "Member " + escapeHTML(item.memberId) + " · " + (item.pointStatus === "credited" ? "POIN MASUK" : "POIN MENUNGGU") : "Non-member"}
                </div>
                ${item.pointStatus === "pending" ? '<button class="btn-secondary" data-retry="' + escapeHTML(item.id) + '" type="button">KIRIM ULANG POIN</button>' : ""}
            </div>
        `)
        .join("");

    container.querySelectorAll("[data-retry]").forEach(button => {
        button.addEventListener("click", () => retryPointAward(button.dataset.retry));
    });
}

// =====================================
// PENGATURAN TARIF
// =====================================

document.getElementById("default-rate").value =
    settings.defaultRate;

document.getElementById("save-settings").addEventListener(
    "click",
    () => {
        const rate = Number(
            document.getElementById("default-rate").value
        );

        if (!Number.isFinite(rate) || rate <= 0) {
            alert("Masukkan tarif yang benar.");
            return;
        }

        settings.defaultRate = rate;

        saveData();

        alert("Pengaturan tarif berhasil disimpan.");
    }
);

// =====================================
// MULAI APLIKASI
// =====================================

function initializeApp() {
    renderUnits();
    renderHistory();
    updateDashboard();

    setInterval(() => {
        updateTimers();
    }, 1000);
}

initializeApp();
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js")
            .then(() => {
                console.log("ELVANO BILLING siap digunakan.");
            })
            .catch(error => {
                console.error(
                    "Service Worker gagal:",
                    error
                );
            });
    });
}


// =====================================
// SUPABASE AUTH — ADMIN VERIFICATION
// Billing lokal tetap berjalan seperti sebelumnya.
// Login ini memverifikasi hak admin; belum mengunci
// tindakan billing atau menyinkronkan transaksi.
// =====================================

let supabaseClient = null;

function setAuthMessage(message, isError = false) {
    const element = document.getElementById("auth-message");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("error", isError);
}

function setAdminStatus(isAdmin, email = "") {
    const status = document.getElementById("admin-status");
    if (!status) return;
    status.innerHTML = '<span class="status-dot"></span>' +
        (isAdmin ? "ADMIN TERVERIFIKASI" : "BELUM LOGIN");
    status.title = email || "";
    document.getElementById("admin-login-button").hidden = isAdmin;
    document.getElementById("admin-logout-button").hidden = !isAdmin;
}

async function verifyAdminSession() {
    if (!supabaseClient) return;
    const { data: { user }, error } = await supabaseClient.auth.getUser();
    if (error || !user) {
        setAdminStatus(false);
        return;
    }

    const { data: isAdmin, error: roleError } =
        await supabaseClient.rpc("elvano_is_admin");

    if (roleError) {
        setAdminStatus(false);
        setAuthMessage("Login berhasil, tetapi pemeriksaan admin gagal: " + roleError.message, true);
        return;
    }

    if (isAdmin === true) {
        setAdminStatus(true, user.email || "");
        setAuthMessage("Akses admin terverifikasi untuk " + (user.email || "akun ini") + ".");
    } else {
        setAdminStatus(false);
        setAuthMessage("Akun berhasil login, tetapi belum terdaftar sebagai admin Elvano.", true);
    }
}

async function initializeSupabaseAuth() {
    const config = window.ELVANO_SUPABASE_CONFIG;
    if (!config || !window.supabase || !config.url || !config.anonKey) {
        setAuthMessage("Konfigurasi Supabase belum tersedia. Periksa supabase-config.js.", true);
        return;
    }

    supabaseClient = window.supabase.createClient(config.url, config.anonKey);

    document.getElementById("admin-login-form").addEventListener("submit", async event => {
        event.preventDefault();
        const email = document.getElementById("admin-email").value.trim();
        const password = document.getElementById("admin-password").value;
        const button = document.getElementById("admin-login-button");
        button.disabled = true;
        button.textContent = "MEMERIKSA...";
        setAuthMessage("Sedang menghubungkan ke Supabase...");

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
        if (error) {
            setAuthMessage("Logout gagal: " + error.message, true);
            return;
        }
        setAdminStatus(false);
        setAuthMessage("Anda sudah logout dari akun admin.");
    });

    supabaseClient.auth.onAuthStateChange((_event, _session) => {
        // Jadwalkan pemeriksaan setelah callback auth selesai.
        setTimeout(() => verifyAdminSession(), 0);
    });

    await verifyAdminSession();
}

initializeSupabaseAuth();
