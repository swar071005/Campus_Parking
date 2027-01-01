const API_BASE = "http://127.0.0.1:5000";
const TOKEN_KEY = "campuspark_token";

let token = localStorage.getItem(TOKEN_KEY);
let currentUser = null;
let isRegisterMode = false;
let vehicles = [];
let slots = [];

let dashboardSyncTimer = null;
let dashboardSyncRunning = false;

const $ = id => document.getElementById(id);

// ======================================
// API REQUESTS
// ======================================

async function api(path, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(API_BASE + path, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        // Do not automatically erase the student session
        // because one request failed.
        throw new Error(data.error || `Request failed (${response.status})`);
    }

    return data;
}

// ======================================
// HELPERS
// ======================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[c]);
}

function notify(message) {
    const box = $("globalMessage");
    if (!box) return;

    box.textContent = message;
    box.classList.add("show");

    setTimeout(() => box.classList.remove("show"), 3000);
}

function authMessage(message, success = false) {
    $("authMessage").textContent = message;
    $("authMessage").style.color = success ? "#20c6b3" : "#ef6464";
}

// ======================================
// LOGIN AND REGISTRATION
// ======================================

function setAuthMode(register) {
    isRegisterMode = register;

    $("nameGroup").classList.toggle("hidden", !register);
    $("name").required = register;

    $("authTitle").textContent = register
        ? "Create your account"
        : "Welcome back";

    $("authSubtitle").textContent = register
        ? "Register to use CampusPark."
        : "Sign in to manage your parking.";

    $("authButton").textContent = register
        ? "Create account"
        : "Sign in";

    $("switchText").textContent = register
        ? "Already have an account?"
        : "Don't have an account?";

    $("switchAuth").textContent = register
        ? "Sign in"
        : "Create account";

    authMessage("");
}

$("switchAuth").addEventListener("click", () => {
    setAuthMode(!isRegisterMode);
});

$("authForm").addEventListener("submit", async e => {
    e.preventDefault();

    const payload = {
        email: $("email").value.trim(),
        password: $("password").value
    };

    if (isRegisterMode) {
        payload.name = $("name").value.trim();
    }

    $("authButton").disabled = true;

    try {
        const result = await api(
            isRegisterMode
                ? "/api/auth/register"
                : "/api/auth/login",
            {
                method: "POST",
                body: JSON.stringify(payload)
            }
        );

        if (!["student", "admin"].includes(result.user.role)) {
            throw new Error("Please use the correct portal for your account.");
        }

        token = result.token;
        currentUser = result.user;

        localStorage.setItem(TOKEN_KEY, token);

        $("authForm").reset();

        await showDashboard();

    } catch (err) {
        authMessage(err.message);

    } finally {
        $("authButton").disabled = false;
    }
});

// ======================================
// DASHBOARD
// ======================================

async function showDashboard() {
    $("authView").classList.add("hidden");
    $("appView").classList.remove("hidden");

    const name = currentUser.name || "User";

    $("sideName").textContent = name;
    $("topName").textContent = name;
    $("welcomeName").textContent = name.split(" ")[0];
    $("userInitial").textContent = name[0].toUpperCase();
    $("sideRole").textContent = currentUser.role;

    $("adminNav").classList.toggle(
        "hidden",
        currentUser.role !== "admin"
    );

    document.querySelectorAll(
        '[data-section="vehicles"],' +

        '[data-section="bookslot"],' +
        '[data-section="bookings"],' +
        '[data-section="profile"]'
    ).forEach(el => {
        el.classList.toggle(
            "hidden",
            currentUser.role !== "student"
        );
    });

    await openSection("overview");

    // Start automatic synchronization after dashboard loads.
    startDashboardSync();
}

// ======================================
// SECTION NAVIGATION
// ======================================

async function openSection(section) {
    document.querySelectorAll(".page-section").forEach(el => {
        el.classList.add("hidden");
    });

    document.querySelectorAll(".nav-link").forEach(el => {
        el.classList.toggle(
            "active",
            el.dataset.section === section
        );
    });

    const element = $(section + "Section");

    if (!element) return;

    element.classList.remove("hidden");

    const titles = {
        overview: "Overview",
        vehicles: "My Vehicles",
        bookslot: "Book Slot",
        bookings: "My Bookings",
        profile: "My Profile",
        admin: "Admin Overview"
    };

    $("pageTitle").textContent = titles[section] || "CampusPark";

    try {
        if (section === "overview") await loadOverview();
        if (section === "vehicles") await loadVehicles();
        if (section === "bookslot") await loadBookSlots();
        if (section === "bookings") await loadBookings();
        if (section === "profile") loadProfile();
        if (section === "admin") await loadAdmin();

    } catch (err) {
        notify(err.message);
    }
}

document.querySelectorAll(".nav-link").forEach(button => {
    button.addEventListener("click", () => {
        openSection(button.dataset.section);
    });
});

document.querySelectorAll("[data-go]").forEach(button => {
    button.addEventListener("click", () => {
        openSection(button.dataset.go);
    });
});

// ======================================
// OVERVIEW
// ======================================

async function loadOverview() {
    const [slotData, vehicleData, bookingData] = await Promise.all([
        api("/api/slots"),
        currentUser.role === "student"
            ? api("/api/vehicles")
            : Promise.resolve([]),
        api("/api/bookings")
    ]);

    $("availableCount").textContent =
        slotData.filter(s => s.status === "available").length;

    $("vehicleCount").textContent =
        currentUser.role === "student"
            ? vehicleData.length
            : "—";

    $("bookingCount").textContent = bookingData.length;
}

// ======================================
// VEHICLES
// ======================================

async function loadVehicles() {
    vehicles = await api("/api/vehicles");

    $("vehicleList").innerHTML = vehicles.length
        ? vehicles.map(v => `
            <article class="data-card">
                <div>
                    <strong>${escapeHTML(v.vehicle_no)}</strong>
                    <small>${escapeHTML(v.vehicle_type)}</small>
                </div>
                <span class="pill">Registered</span>
            </article>
        `).join("")
        : '<article class="data-card">No vehicles registered. Add your first vehicle above.</article>';
}

$("vehicleForm").addEventListener("submit", async e => {
    e.preventDefault();

    try {
        await api("/api/vehicles", {
            method: "POST",
            body: JSON.stringify({
                vehicle_no: $("vehicleNo").value.trim().toUpperCase(),
                vehicle_type: $("vehicleType").value
            })
        });

        $("vehicleForm").reset();

        notify("Vehicle registered successfully.");

        await loadVehicles();
        await loadOverview();

    } catch (err) {
        notify(err.message);
    }
});

// ======================================
// PARKING SLOTS
// ======================================

async function loadSlots() {
    slots = await api("/api/slots");

    if (!updateCampusParkingMap("slotList", slots)) {
        renderCampusParkingMap("slotList", slots, bookSlot);
    }
}

async function loadBookSlots() {
    const [slotData, vehicleData] = await Promise.all([
        api("/api/slots"),
        api("/api/vehicles")
    ]);

    slots = slotData;
    vehicles = vehicleData;

    if (!updateCampusParkingMap("bookSlotList", slots)) {
        renderCampusParkingMap("bookSlotList", slots, bookSlot);
    }
}
let pendingParkingSlot = null;
let selectedVehicleId = null;

function closeVehicleModal() {
    $("vehicleModal").classList.add("hidden");
    pendingParkingSlot = null;
    selectedVehicleId = null;
}

function openVehicleModal(slot, matchingVehicles) {
    pendingParkingSlot = slot;
    selectedVehicleId = Number(matchingVehicles[0].id);

    $("vehicleModalSubtitle").textContent =
        `Choose a vehicle for parking slot ${slot.slot_number}`;

    $("vehicleOptions").innerHTML = matchingVehicles.map((vehicle, index) => `
        <label class="vehicle-option ${index === 0 ? "selected" : ""}">
            <span class="vehicle-option-icon">
                ${["Motorcycles", "Scooters", "Mopeds", "Electric Two-Wheelers", "Two Wheeler"].includes(vehicle.vehicle_type) ? "🏍️" : "🚗"}
            </span>
            <span class="vehicle-option-info">
                <strong>${escapeHTML(vehicle.vehicle_no)}</strong>
                <small>${escapeHTML(vehicle.vehicle_type)}</small>
            </span>
            <input type="radio" name="campusVehicle"
                value="${Number(vehicle.id)}" ${index === 0 ? "checked" : ""}>
        </label>
    `).join("");

    $("vehicleOptions").querySelectorAll(".vehicle-option").forEach(card => {
        card.addEventListener("click", () => {
            const radio = card.querySelector("input");
            selectedVehicleId = Number(radio.value);

            $("vehicleOptions").querySelectorAll(".vehicle-option")
                .forEach(item => item.classList.remove("selected"));

            card.classList.add("selected");
            radio.checked = true;
        });
    });

    $("vehicleModal").classList.remove("hidden");
}

$("vehicleModalClose").addEventListener("click", closeVehicleModal);
$("vehicleModalCancel").addEventListener("click", closeVehicleModal);

$("vehicleModal").addEventListener("click", event => {
    if (event.target === $("vehicleModal")) closeVehicleModal();
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" &&
        !$("vehicleModal").classList.contains("hidden")) {
        closeVehicleModal();
    }
});

function showBookingSuccess(booking, slot, vehicle) {
    const rawDate = booking.booking_date || new Date().toISOString();
    const parsedDate = new Date(String(rawDate).replace(" ", "T"));

    $("successBookingId").textContent = "#" + booking.id;
    $("successVehicle").textContent = vehicle.vehicle_no;
    $("successVehicleType").textContent = vehicle.vehicle_type;
    $("successSlot").textContent = slot.slot_number;

    $("successTime").textContent = Number.isNaN(parsedDate.getTime())
        ? rawDate
        : parsedDate.toLocaleString();

    $("bookingSuccessModal").classList.remove("hidden");
}

function closeBookingSuccess() {
    $("bookingSuccessModal").classList.add("hidden");
}

$("successDone").addEventListener("click", closeBookingSuccess);

$("bookingSuccessModal").addEventListener("click", event => {
    if (event.target === $("bookingSuccessModal")) {
        closeBookingSuccess();
    }
});

$("vehicleModalConfirm").addEventListener("click", async () => {
    if (!pendingParkingSlot || !selectedVehicleId) {
        notify("Please select a vehicle.");
        return;
    }

    const slot = pendingParkingSlot;
    const vehicle = vehicles.find(
        item => Number(item.id) === Number(selectedVehicleId)
    );

    if (!vehicle) {
        notify("Selected vehicle not found. Please try again.");
        return;
    }

    const button = $("vehicleModalConfirm");
    button.disabled = true;
    button.textContent = "Booking...";

    try {
        const result = await api("/api/bookings", {
            method: "POST",
            body: JSON.stringify({
                slot_id: Number(slot.id),
                vehicle_id: Number(vehicle.id)
            })
        });

        closeVehicleModal();

        await loadSlots();
        await loadOverview();
        await loadBookings();

        const bookingRecords = await api("/api/bookings");

        const booking = bookingRecords.find(
            item => Number(item.id) === Number(result.booking_id)
        );

        if (booking) {
            showBookingSuccess(booking, slot, vehicle);
        } else {
            notify("Booking successful! Reference #" + result.booking_id);
        }

    } catch (err) {
        notify(err.message);
    } finally {
        button.disabled = false;
        button.textContent = "Confirm Booking";
    }
});
async function bookSlot(id) {
    try {
        if (!vehicles.length) {
            vehicles = await api("/api/vehicles");
        }

        if (!vehicles.length) {
            notify("Register a vehicle first.");
            return openSection("vehicles");
        }

        const slot = slots.find(s => Number(s.id) === Number(id));

        if (!slot) {
            notify("Parking slot not found. Refresh and try again.");
            return;
        }

        if (String(slot.status).toLowerCase() !== "available") {
            notify("This parking slot is no longer available.");
            await loadBookSlots();
            return;
        }

        const matches = vehicles.filter(
            vehicle => {
                const type = vehicle.vehicle_type;
                const zone = slot.zone;

                if (type === "Two Wheeler") {
                    return ["Motorcycles", "Scooters", "Mopeds", "Electric Two-Wheelers"].includes(zone);
                }
                if (type === "Four Wheeler") {
                    return ["Hatchbacks", "Sedans", "SUVs / Jeeps", "Electric Cars"].includes(zone);
                }
                return type === zone;
            }
        );

        if (!matches.length) {
            notify("Register a vehicle matching this parking zone.");
            return openSection("vehicles");
        }

        openVehicleModal(slot, matches);

    } catch (err) {
        notify(err.message);
    }
}
// ======================================
// BOOKINGS
// ======================================

async function loadBookings() {
    const bookings = await api("/api/bookings");

    $("bookingList").innerHTML = bookings.length
        ? bookings.map(b => `
            <article class="data-card">
                <div>
                    <strong>
                        ${escapeHTML(b.vehicle_no)}
                        · Slot ${escapeHTML(b.slot_number)}
                    </strong>

                    <small>
                        ${escapeHTML(b.zone)}
                        · Booking #${Number(b.id)}
                    </small>

                    <small>Booked: ${escapeHTML(b.booking_date)}</small>

                    ${b.entry_time
                        ? `<small>Entry: ${escapeHTML(b.entry_time)}</small>`
                        : ""}

                    ${b.exit_time
                        ? `<small>Exit: ${escapeHTML(b.exit_time)}</small>`
                        : ""}
                </div>

                <div>
                    <span class="pill ${escapeHTML(b.status)}">
                        ${escapeHTML(b.status)}
                    </span>

                    <button class="action-btn" data-receipt="${Number(b.id)}">View Receipt</button>

                    ${b.status === "booked"
                        ? `<button class="action-btn" data-cancel="${Number(b.id)}">Cancel</button>`
                        : ""}
                </div>
            </article>
        `).join("")
        : '<article class="data-card">No bookings yet.</article>';

    document.querySelectorAll("[data-cancel]").forEach(button => {
        button.addEventListener("click", () => {
            cancelBooking(Number(button.dataset.cancel));
        });
    });

    document.querySelectorAll("[data-receipt]").forEach(button => {
        button.addEventListener("click", () => {
            viewBookingReceipt(Number(button.dataset.receipt));
        });
    });
}


async function viewBookingReceipt(id) {
    try {
        const receipt = await api(`/api/bookings/${id}/receipt`);

        $("receiptNumber").textContent = receipt.receipt_number;
        $("receiptBookingId").textContent = "#" + receipt.booking_id;
        $("receiptStudent").textContent = receipt.student_name;
        $("receiptEmail").textContent = receipt.student_email;
        $("receiptVehicle").textContent = receipt.vehicle_no;
        $("receiptVehicleType").textContent = receipt.vehicle_type;
        $("receiptSlot").textContent = receipt.slot_number;
        $("receiptZone").textContent = receipt.zone;
        $("receiptDate").textContent = receipt.booking_date;
        $("receiptIssued").textContent = receipt.issued_at;
        $("receiptStatus").textContent = receipt.status.toUpperCase();

        $("receiptModal").classList.remove("hidden");
    } catch (err) {
        notify(err.message || "Unable to load receipt.");
    }
}

function closeBookingReceipt() {
    $("receiptModal").classList.add("hidden");
}

$("receiptClose").addEventListener("click", closeBookingReceipt);

$("receiptModal").addEventListener("click", event => {
    if (event.target === $("receiptModal")) {
        closeBookingReceipt();
    }
});

async function cancelBooking(id) {
    if (!confirm("Cancel this booking?")) return;

    try {
        await api(`/api/bookings/${id}/cancel`, {
            method: "POST"
        });

        notify("Booking cancelled.");

        await loadBookings();
        await loadOverview();
        await loadSlots();

    } catch (err) {
        notify(err.message);
    }
}

// ======================================
// PROFILE
// ======================================

function loadProfile() {
    $("profileName").value = currentUser.name || "";
    $("profileEmail").value = currentUser.email || "";
    $("profileMessage").textContent = "";
}

// Your current backend does not provide PUT /api/profile.
// Keep profile display available without sending an unsupported request.
$("profileForm").addEventListener("submit", e => {
    e.preventDefault();
    $("profileMessage").textContent =
        "Profile editing is not currently available.";
});

// ======================================
// ADMIN
// ======================================

async function loadAdmin() {
    const s = await api("/api/admin/stats");

    $("adminStudents").textContent = s.students;
    $("adminVehicles").textContent = s.vehicles;
    $("adminTotal").textContent = s.total_slots;
    $("adminAvailable").textContent = s.available_slots;
    $("adminOccupied").textContent = s.occupied_slots;
    $("adminBookings").textContent = s.total_bookings;
}

// ======================================
// MANUAL REFRESH
// ======================================

$("refreshBookSlots").addEventListener("click", () => {
    loadBookSlots().catch(e => notify(e.message));
});

$("refreshBookings").addEventListener("click", () => {
    loadBookings().catch(e => notify(e.message));
});

$("refreshAdmin").addEventListener("click", () => {
    loadAdmin().catch(e => notify(e.message));
});

// ======================================
// LOGOUT
// ======================================

function logout(show = true) {
    stopDashboardSync();

    localStorage.removeItem(TOKEN_KEY);

    token = null;
    currentUser = null;
    vehicles = [];
    slots = [];

    $("appView").classList.add("hidden");
    $("authView").classList.remove("hidden");

    $("authForm").reset();

    setAuthMode(false);

    if (show) {
        authMessage("Signed out successfully.", true);
    }
}

$("logoutButton").addEventListener("click", () => logout());

// ======================================
// AUTOMATIC DASHBOARD SYNCHRONIZATION
// ======================================

async function syncDashboardData() {
    if (!token || !currentUser) return;
    if (document.hidden) return;
    if (dashboardSyncRunning) return;

    dashboardSyncRunning = true;

    try {
        const activeSection = document.querySelector(
            ".page-section:not(.hidden)"
        );

        if (!activeSection) return;

        const section = activeSection.id.replace("Section", "");

        if (section === "overview") {
            await loadOverview();
        } else if (section === "bookings") {
            await loadBookings();
        } else if (section === "bookslot") {
            await loadBookSlots();
        } else if (section === "vehicles") {
            await loadVehicles();
        } else if (section === "admin") {
            await loadAdmin();
        }

    } catch (err) {
        console.error("Dashboard synchronization failed:", err);

    } finally {
        dashboardSyncRunning = false;
    }
}

function startDashboardSync() {
    stopDashboardSync();

    dashboardSyncTimer = setInterval(() => {
        syncDashboardData();
    }, 5000);
}

function stopDashboardSync() {
    if (dashboardSyncTimer !== null) {
        clearInterval(dashboardSyncTimer);
        dashboardSyncTimer = null;
    }
}

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && token && currentUser) {
        syncDashboardData();
    }
});

// ======================================
// RESTORE EXISTING SESSION
// ======================================

async function startApp() {
    if (!token) return;

    try {
        const result = await api("/api/auth/me");

        if (!["student", "admin"].includes(result.user.role)) {
            throw new Error("Use the correct portal.");
        }

        currentUser = result.user;

        await showDashboard();

    } catch (err) {
        console.error("Session restoration failed:", err);

        // Only clear the session when session restoration itself fails.
        logout(false);
    }
}

startApp();

// ======================================
// REAL-TIME PARKING UPDATES
// ======================================

const parkingSocket = io("http://127.0.0.1:5000");

parkingSocket.on("parking_update", async () => {
    if (!token || !currentUser || document.hidden) return;

    console.log("Live parking update received.");

    await syncDashboardData();
});

parkingSocket.on("connect", () => {
    console.log("Student dashboard connected to live parking updates.");
});

parkingSocket.on("disconnect", () => {
    console.log("Student dashboard disconnected from live updates.");
});
