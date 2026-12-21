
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

function startSession(unit) {
    if (sessions[unit]) {
        alert("Unit sedang digunakan!");
        return;
    }

    const customer = prompt(
        "Masukkan nama pelanggan:"
    );

    if (customer === null) return;

    const customerName = customer.trim();

    if (!customerName) {
        alert("Nama pelanggan harus diisi.");
        return;
    }

    const rateInput = prompt(
        "Masukkan tarif per jam untuk PS " + unit + ":",
        settings.defaultRate
    );

    if (rateInput === null) return;

    const rate = Number(rateInput);

    if (!Number.isFinite(rate) || rate <= 0) {
        alert("Tarif harus berupa angka lebih dari nol.");
        return;
    }

    sessions[unit] = {
        customer: customerName,
        rate: rate,
        startTime: Date.now()
    };

    saveData();
    renderUnits();
    updateDashboard();
}

// =====================================
// MENGAKHIRI RENTAL
// =====================================

function stopSession(unit) {
    const session = sessions[unit];

    if (!session) return;

    const result = calculateBill(
        session.startTime,
        session.rate
    );

    const minutes = Math.floor(result.elapsed / 60000);

    const confirmStop = confirm(
        "SELESAI RENTAL PS " + unit +
        "\n\nPelanggan: " + session.customer +
        "\nDurasi aktual: " + minutes + " menit" +
        "\nDurasi tagihan: " +
        (result.roundedIntervals * 15) + " menit" +
        "\nTarif per jam: " + rupiah(session.rate) +
        "\nTotal: " + rupiah(result.amount) +
        "\n\nAkhiri sesi rental?"
    );

    if (!confirmStop) return;

    history.unshift({
        unit: unit,
        customer: session.customer,
        rate: session.rate,
        startTime: session.startTime,
        endTime: Date.now(),
        duration: result.elapsed,
        roundedIntervals: result.roundedIntervals,
        amount: result.amount
    });

    delete sessions[unit];

    saveData();
    renderUnits();
    renderHistory();
    updateDashboard();

    alert(
        "Rental selesai!\nTotal tagihan: " +
        rupiah(result.amount)
    );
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
                <div style="
                    margin-top:6px;
                    color:#a5f52b;
                    font-weight:bold;
                ">
                    ${rupiah(item.amount)}
                </div>
            </div>
        `)
        .join("");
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
