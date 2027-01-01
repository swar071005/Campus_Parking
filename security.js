const API_BASE="http://127.0.0.1:5000";
const TOKEN_KEY="campuspark_security_token";
let token=localStorage.getItem(TOKEN_KEY);
let currentUser=null;
let bookings=[];
let slots=[];
let securityRefreshTimer=null;
let securityRefreshRunning=false;
const $=id=>document.getElementById(id);

async function api(path,options={}) {
    const headers={"Content-Type":"application/json",...(options.headers||{})};
    if(token)headers.Authorization=`Bearer ${token}`;
    const response=await fetch(API_BASE+path,{...options,headers});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||`Request failed (${response.status})`);
    return data;
}

function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);}
function message(v){$("message").textContent=v;}

$("loginForm").addEventListener("submit",async e=>{
    e.preventDefault();
    $("loginButton").disabled=true;
    $("loginMessage").textContent="Signing in...";
    try{
        const result=await api("/api/auth/login",{method:"POST",body:JSON.stringify({
            email:$("email").value.trim(),password:$("password").value
        })});
        if(result.user.role!=="security")throw new Error("Use a Security Office account.");
        token=result.token;
        currentUser=result.user;
        localStorage.setItem(TOKEN_KEY,token);
        await startPortal();
    }catch(err){$("loginMessage").textContent=err.message;}
    finally{$("loginButton").disabled=false;}
});

async function startPortal(){
    $("loginView").classList.add("hidden");
    $("appView").classList.remove("hidden");
    $("staffName").textContent=currentUser.name;
    $("topStaff").textContent=currentUser.name;
    $("welcomeName").textContent=currentUser.name;
    await loadAll();
    await openView("overview");
    startSecurityRefresh();
}

async function loadAll(){
    const [b,s]=await Promise.all([
        api("/api/bookings"),
        api("/api/security/parking-status")
    ]);
    bookings=b;
    slots=s;
    updateStats();
}

function startSecurityRefresh(){
    if(securityRefreshTimer)clearInterval(securityRefreshTimer);

    securityRefreshTimer=setInterval(async()=>{
        if(!token || !currentUser || document.hidden || securityRefreshRunning)return;

        const view=document.querySelector(".nav-item.active")?.dataset.view||"overview";
        if(view!=="overview" && view!=="parking")return;

        securityRefreshRunning=true;

        try{
            await loadAll();

            if(view==="parking"){
                renderParking();
            }
        }catch(err){
            console.error("Automatic security refresh failed:",err);
        }finally{
            securityRefreshRunning=false;
        }
    },8000);
}

function updateStats(){
    $("pendingCount").textContent=bookings.filter(b=>b.status==="booked").length;
    $("insideCount").textContent=bookings.filter(b=>b.status==="active").length;
    $("completedCount").textContent=bookings.filter(b=>b.status==="completed").length;
    $("totalCount").textContent=bookings.length;
    $("availableCount").textContent=slots.filter(s=>s.status==="available").length;
    $("occupiedCount").textContent=slots.filter(s=>s.status==="occupied").length;
}

async function openView(view){
    document.querySelectorAll(".view-section").forEach(s=>s.classList.add("hidden"));
    document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
    $(view+"View").classList.remove("hidden");
    const titles={overview:"Security Overview",records:"Booking Records",checkin:"Vehicle Check-in",checkout:"Vehicle Check-out",parking:"Parking Status",history:"Entry / Exit History",profile:"My Profile"};
    $("pageTitle").textContent=titles[view];
    try{
        if(view==="overview")await loadAll();
        if(view==="records")await renderRecords();
        if(view==="checkin")renderActionList("checkin");
        if(view==="checkout")renderActionList("checkout");
        if(view==="parking")renderParking();
        if(view==="history")await renderHistory();
        if(view==="profile")loadProfile();
    }catch(err){message(err.message);}
}

document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>openView(b.dataset.view)));
document.querySelectorAll("[data-open]").forEach(b=>b.addEventListener("click",()=>openView(b.dataset.open)));

function recordHTML(b,action=false){
    let button="";
    if(action&&b.status==="booked")button=`<button class="action-btn" data-action="checkin" data-id="${Number(b.id)}">✓ Check in</button>`;
    if(action&&b.status==="active")button=`<button class="action-btn checkout" data-action="checkout" data-id="${Number(b.id)}">↗ Check out</button>`;
    return `<article class="record-card">
        <div>
            <strong>${esc(b.vehicle_no)} · Slot ${esc(b.slot_number)}</strong>
            <small>${esc(b.student_name||"Student")} · ${esc(b.zone)} · Booking #${Number(b.id)}</small>
            <small>Status: <span class="status ${esc(b.status)}">${esc(b.status)}</span></small>
            ${b.entry_time?`<small>Entry: ${esc(b.entry_time)}</small>`:""}
            ${b.exit_time?`<small>Exit: ${esc(b.exit_time)}</small>`:""}
        </div>${button}
    </article>`;
}

async function renderRecords(){
    await loadAll();
    const q=$("searchInput").value.trim().toLowerCase();
    const list=bookings.filter(b=>[b.vehicle_no,b.slot_number,b.student_name,b.id].some(v=>String(v??"").toLowerCase().includes(q)));
    $("recordsList").innerHTML=list.length?list.map(b=>recordHTML(b,true)).join(""):"<article class='record-card'>No matching records.</article>";
    bindActions();
}

function renderActionList(type){
    const filtered=bookings.filter(b=>type==="checkin"?b.status==="booked":b.status==="active");
    const target=$(type==="checkin"?"checkinList":"checkoutList");
    target.innerHTML=filtered.length?filtered.map(b=>recordHTML(b,true)).join(""):`<article class="record-card">No vehicles ${type==="checkin"?"awaiting entry":"currently inside"}.</article>`;
    bindActions();
}

function bindActions(){
    document.querySelectorAll("[data-action]").forEach(button=>{
        button.addEventListener("click",()=>securityAction(button.dataset.id,button.dataset.action,button));
    });
}

async function securityAction(id,action,button){
    const wording=action==="checkin"?"allow this vehicle to enter":"record this vehicle's exit";
    if(!confirm(`Are you sure you want to ${wording}?`))return;
    button.disabled=true;
    try{
        const result=await api(`/api/security/${action}/${id}`,{method:"POST"});
        message(result.message);
        await loadAll();
        const active=document.querySelector(".nav-item.active")?.dataset.view||"overview";
        await openView(active);
    }catch(err){message(err.message);button.disabled=false;}
}

function renderMaintenanceControls() {
    const container = $("maintenanceList");
    if (!container) return;

    container.innerHTML = slots.map(slot => {
        const status = String(slot.status || "available").toLowerCase();
        const hasBooking = bookings.some(b =>
            Number(b.slot_id) === Number(slot.id) &&
            ["booked", "active"].includes(String(b.status).toLowerCase())
        );

        const blocked = status === "occupied" || hasBooking;
        const nextStatus = status === "maintenance" ? "available" : "maintenance";

        let action = "";

        if (blocked) {
            action = `<small class="maintenance-locked">${status === "occupied" ? "Occupied — locked" : "Booking in progress — locked"}</small>`;
        } else {
            action = `<button class="secondary-btn maintenance-toggle"
                data-slot-id="${Number(slot.id)}"
                data-slot-number="${esc(slot.slot_number)}"
                data-next-status="${nextStatus}">
                ${nextStatus === "maintenance" ? "Mark Maintenance" : "Mark Available"}
            </button>`;
        }

        return `
            <article class="parking-card ${esc(status)}">
                <strong>${esc(slot.slot_number)}</strong>
                <small>${esc(slot.zone)}</small>
                <small>Status: ${esc(status.toUpperCase())}</small>
                ${action}
            </article>
        `;
    }).join("");

    container.querySelectorAll(".maintenance-toggle").forEach(button => {
        button.addEventListener("click", async () => {
            const id = Number(button.dataset.slotId);
            const slotNumber = button.dataset.slotNumber;
            const nextStatus = button.dataset.nextStatus;

            if (!confirm(`Change ${slotNumber} to ${nextStatus.toUpperCase()}?`)) return;

            button.disabled = true;

            try {
                const result = await api(`/api/slots/${id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ status: nextStatus })
                });

                message(result.message || "Slot status updated.");
                await loadAll();
                renderParking();
            } catch (err) {
                message(err.message);
                button.disabled = false;
            }
        });
    });
}

function renderParking() {
    renderMaintenanceControls();

    if (!updateCampusParkingMap("parkingList", slots)) {
        renderCampusParkingMap("parkingList", slots);
    }
}async function renderHistory(){
    const history=await api("/api/security/history");
    $("historyList").innerHTML=history.length?history.map(b=>`
        <article class="record-card">
            <div>
                <strong>${esc(b.vehicle_no)} · Slot ${esc(b.slot_number)}</strong>
                <small>${esc(b.student_name)} · Booking #${Number(b.id)}</small>
                <small>Entry: ${esc(b.entry_time||"Not recorded")}</small>
                <small>Exit: ${esc(b.exit_time||"Not recorded")}</small>
            </div>
            <span class="status ${esc(b.status)}">${esc(b.status)}</span>
        </article>`).join(""):"<article class='record-card'>No entry or exit history yet.</article>";
}

function loadProfile(){
    $("profileName").value=currentUser.name;
    $("profileEmail").value=currentUser.email;
    $("profileMessage").textContent="";
}

$("profileForm").addEventListener("submit",async e=>{
    e.preventDefault();
    try{
        await api("/api/profile",{method:"PUT",body:JSON.stringify({
            name:$("profileName").value.trim(),
            email:$("profileEmail").value.trim()
        })});
        currentUser.name=$("profileName").value.trim();
        currentUser.email=$("profileEmail").value.trim();
        $("staffName").textContent=currentUser.name;
        $("topStaff").textContent=currentUser.name;
        $("welcomeName").textContent=currentUser.name;
        $("profileMessage").textContent="Profile updated successfully.";
    }catch(err){$("profileMessage").textContent=err.message;}
});

document.querySelectorAll("[data-refresh]").forEach(b=>b.addEventListener("click",async()=>{
    try{
        await loadAll();
        const view=document.querySelector(".nav-item.active")?.dataset.view||"overview";
        await openView(view);
    }catch(err){message(err.message);}
}));
$("searchInput").addEventListener("input",()=>renderRecords().catch(e=>message(e.message)));

function logout(){
    if(securityRefreshTimer){
        clearInterval(securityRefreshTimer);
        securityRefreshTimer=null;
    }

    localStorage.removeItem(TOKEN_KEY);
    token=null;currentUser=null;bookings=[];slots=[];
    $("appView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    $("loginForm").reset();
}
$("logoutButton").addEventListener("click",logout);

async function init(){
    if(!token)return;
    try{
        const result=await api("/api/auth/me");
        if(result.user.role!=="security")throw new Error("Not a security account.");
        currentUser=result.user;
        await startPortal();
    }catch(err){logout();}
}
init();

// ======================================
// REAL-TIME PARKING UPDATES
// ======================================

const securitySocket = io("http://127.0.0.1:5000");

securitySocket.on("parking_update", async () => {
    if (!token || !currentUser || document.hidden) return;

    console.log("Live parking update received.");

    try {
        await loadAll();

        const view = document.querySelector(
            ".nav-item.active"
        )?.dataset.view || "overview";

        await openView(view);

    } catch (err) {
        console.error("Live parking refresh failed:", err);
    }
});

securitySocket.on("connect", () => {
    console.log("Security dashboard connected to live parking updates.");
});

securitySocket.on("disconnect", () => {
    console.log("Security dashboard disconnected from live updates.");
});
