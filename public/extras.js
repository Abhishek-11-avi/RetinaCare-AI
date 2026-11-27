/*
  RetinaCare extras: Specialist Doctors, Patients, Appointments, Chatbot.
  Loaded AFTER the main inline script in index.html.
  Needs the Node server (npm start) because it calls /api/... endpoints.
*/
(function () {
    "use strict";

    const EXTRA_PAGES = ["doctorsPage", "patientsPage"];
    const state = { doctors: [], patients: [], appointments: [] };

    const $ = (id) => document.getElementById(id);
    const esc = (s) =>
        String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
        }[c]));
    const initials = (name) =>
        name.replace(/^Dr\.?\s*/i, "").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

    async function api(path, options) {
        const res = await fetch(path, {
            headers: { "Content-Type": "application/json" },
            ...options,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Request failed");
        return data;
    }

    /* =====================================================
       Navigation (extends the original page switching)
       ===================================================== */
    const originalShowScreening = window.showScreening;
    const originalShowDashboard = window.showDashboard;

    function hideExtraPages() {
        EXTRA_PAGES.forEach((id) => $(id).classList.remove("visible"));
        ["doctorsNav", "patientsNav"].forEach((id) => $(id).classList.remove("active"));
    }

    window.showScreening = function () {
        hideExtraPages();
        originalShowScreening();
    };
    window.showDashboard = function () {
        hideExtraPages();
        originalShowDashboard();
    };

    function showExtra(pageId, navId) {
        $("screeningPage").classList.add("hidden");
        $("dashboardPage").classList.remove("visible");
        ["screeningNav", "dashboardNav"].forEach((id) => $(id).classList.remove("active"));
        hideExtraPages();
        $(pageId).classList.add("visible");
        $(navId).classList.add("active");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    window.showDoctors = function () {
        showExtra("doctorsPage", "doctorsNav");
        loadDoctors();
    };
    window.showPatients = function () {
        showExtra("patientsPage", "patientsNav");
        loadPatients();
    };

    /* =====================================================
       Doctors
       ===================================================== */
    async function loadDoctors() {
        try {
            state.doctors = await api("/api/doctors");
            fillSpecialtyFilter();
            renderDoctors();
        } catch (e) {
            $("doctorGrid").innerHTML =
                '<div class="empty-state">Could not load doctors. Start the server with <b>npm start</b> and open <b>http://localhost:3000</b>.</div>';
        }
    }

    function fillSpecialtyFilter() {
        const select = $("doctorSpecialty");
        const current = select.value;
        const specs = [...new Set(state.doctors.map((d) => d.specialty))].sort();
        select.innerHTML =
            '<option value="">All specialties</option>' +
            specs.map((s) => `<option>${esc(s)}</option>`).join("");
        select.value = current;
    }

    function renderDoctors() {
        const q = $("doctorSearch").value.toLowerCase().trim();
        const spec = $("doctorSpecialty").value;
        const teleOnly = $("doctorTele").checked;

        const list = state.doctors.filter((d) => {
            const hay = (d.name + d.hospital + d.city + d.state + d.specialty).toLowerCase();
            return (!q || hay.includes(q)) && (!spec || d.specialty === spec) && (!teleOnly || d.telemedicine);
        });

        $("doctorCount").textContent = list.length + " specialist" + (list.length === 1 ? "" : "s");

        if (!list.length) {
            $("doctorGrid").innerHTML = '<div class="empty-state">No doctors match your search.</div>';
            return;
        }

        $("doctorGrid").innerHTML = list
            .map(
                (d) => `
            <article class="card doctor-card">
                <div class="doctor-top">
                    <div class="avatar">${esc(initials(d.name))}</div>
                    <div>
                        <div class="doctor-name">${esc(d.name)}</div>
                        <div class="doctor-spec">${esc(d.specialty)}</div>
                    </div>
                </div>
                <div class="doctor-meta">
                    <div>🎓 ${esc(d.qualification)} · ${esc(d.experience)} yrs experience</div>
                    <div>🏥 ${esc(d.hospital)}, ${esc(d.city)}</div>
                    <div>🗣 ${esc(d.languages.join(", "))}</div>
                    <div>⭐ ${esc(d.rating)} rating</div>
                </div>
                <div class="tag-row">
                    ${d.available.map((day) => `<span class="tag">${esc(day)}</span>`).join("")}
                    ${d.telemedicine ? '<span class="tag green">Telemedicine</span>' : ""}
                </div>
                <div class="doctor-footer">
                    <div class="fee">₹${esc(d.fee)} <small>/ consultation</small></div>
                    <button class="primary-button" data-book="${esc(d.id)}">Book</button>
                </div>
            </article>`
            )
            .join("");

        $("doctorGrid").querySelectorAll("[data-book]").forEach((btn) =>
            btn.addEventListener("click", () => openBooking(btn.dataset.book))
        );
    }

    /* ---------- booking modal ---------- */
    function openBooking(doctorId, patientId) {
        const doctor = state.doctors.find((d) => d.id === doctorId);
        if (!doctor) return;
        $("bookDoctorId").value = doctor.id;
        $("bookDoctorName").textContent = doctor.name + " — " + doctor.specialty;
        $("bookTelemedOption").disabled = !doctor.telemedicine;

        // minimum date = today
        const today = new Date().toISOString().slice(0, 10);
        $("bookDate").min = today;
        $("bookDate").value = "";

        const sel = $("bookPatientSelect");
        sel.innerHTML =
            '<option value="">— New / walk-in patient —</option>' +
            state.patients.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.age)}y)</option>`).join("");
        sel.value = patientId || "";
        fillBookingFromPatient();

        $("bookingModal").classList.add("open");
    }

    function fillBookingFromPatient() {
        const p = state.patients.find((x) => x.id === $("bookPatientSelect").value);
        if (p) {
            $("bookPatientName").value = p.name;
            $("bookPhone").value = p.phone || "";
            $("bookReason").value = p.drLevel >= 2 ? "Referable DR (Level " + p.drLevel + ") — specialist review" : "";
        }
    }

    function closeBooking() {
        $("bookingModal").classList.remove("open");
    }

    async function submitBooking(event) {
        event.preventDefault();
        try {
            const appt = await api("/api/appointments", {
                method: "POST",
                body: JSON.stringify({
                    doctorId: $("bookDoctorId").value,
                    patientId: $("bookPatientSelect").value,
                    patientName: $("bookPatientName").value,
                    phone: $("bookPhone").value,
                    date: $("bookDate").value,
                    mode: $("bookMode").value,
                    reason: $("bookReason").value,
                }),
            });
            closeBooking();
            window.showToast("Appointment confirmed with " + appt.doctorName + " ✓");
            $("bookingForm").reset();
            if ($("patientsPage").classList.contains("visible")) loadPatients();
        } catch (e) {
            window.showToast(e.message);
        }
    }

    /* =====================================================
       Patients
       ===================================================== */
    async function loadPatients() {
        try {
            const [patients, doctors, appointments] = await Promise.all([
                api("/api/patients"),
                api("/api/doctors"),
                api("/api/appointments"),
            ]);
            state.patients = patients;
            state.doctors = doctors;
            state.appointments = appointments;
            renderPatients();
            renderAppointments();
        } catch (e) {
            $("patientRows").innerHTML =
                '<tr><td colspan="6">Could not load patients. Start the server with <b>npm start</b> and open <b>http://localhost:3000</b>.</td></tr>';
        }
    }

    function doctorName(id) {
        const d = state.doctors.find((x) => x.id === id);
        return d ? d.name : "";
    }

    function renderPatients() {
        const q = $("patientSearch").value.toLowerCase().trim();
        const filter = $("patientFilter").value;

        const list = state.patients.filter((p) => {
            const hay = (p.name + p.village + p.phone).toLowerCase();
            const matchQ = !q || hay.includes(q);
            const matchF =
                !filter ||
                (filter === "referable" && p.drLevel >= 2) ||
                (filter === "pending" && p.status === "Pending review") ||
                (filter === "referred" && p.status === "Referred");
            return matchQ && matchF;
        });

        const referable = state.patients.filter((p) => p.drLevel >= 2).length;
        $("pStatTotal").textContent = state.patients.length;
        $("pStatReferable").textContent = referable;
        $("pStatPending").textContent = state.patients.filter((p) => p.status === "Pending review").length;
        $("pStatAppts").textContent = state.appointments.length;

        if (!list.length) {
            $("patientRows").innerHTML = '<tr><td colspan="6"><div class="empty-state">No patients found.</div></td></tr>';
            return;
        }

        $("patientRows").innerHTML = list
            .map((p) => {
                const statusClass = p.status === "Referred" ? "referred" : p.status === "Pending review" ? "pending" : "";
                return `
            <tr>
                <td><b>${esc(p.name)}</b><span class="cell-sub">${esc(p.age)}y · ${esc(p.gender)} · ${esc(p.village || "—")}</span></td>
                <td>${p.diabetesYears ? esc(p.diabetesYears) + " yrs" : "—"}<span class="cell-sub">HbA1c ${p.hba1c ? esc(p.hba1c) + "%" : "—"}</span></td>
                <td><span class="level-badge level-${esc(p.drLevel)}">Level ${esc(p.drLevel)}</span></td>
                <td><span class="status-pill ${statusClass}">${esc(p.status)}</span>
                    ${p.doctorId ? `<span class="cell-sub">${esc(doctorName(p.doctorId))}</span>` : ""}</td>
                <td>
                    <button class="mini-btn" data-refer="${esc(p.id)}">Refer / Book</button>
                    <button class="mini-btn danger" data-del="${esc(p.id)}" title="Delete">🗑</button>
                </td>
            </tr>`;
            })
            .join("");

        $("patientRows").querySelectorAll("[data-refer]").forEach((b) =>
            b.addEventListener("click", () => {
                const p = state.patients.find((x) => x.id === b.dataset.refer);
                // suggest the best doctor: retina specialist first
                const best =
                    state.doctors.find((d) => /retina/i.test(d.specialty) && d.telemedicine) || state.doctors[0];
                openBooking(best ? best.id : "", p.id);
            })
        );
        $("patientRows").querySelectorAll("[data-del]").forEach((b) =>
            b.addEventListener("click", async () => {
                if (!confirm("Delete this patient record?")) return;
                try {
                    await api("/api/patients/" + b.dataset.del, { method: "DELETE" });
                    window.showToast("Patient deleted");
                    loadPatients();
                } catch (e) {
                    window.showToast(e.message);
                }
            })
        );
    }

    function renderAppointments() {
        const box = $("apptList");
        if (!state.appointments.length) {
            box.innerHTML = '<div class="empty-state" style="padding:18px">No appointments yet. Book one from a doctor card or the patient table.</div>';
            return;
        }
        box.innerHTML = state.appointments
            .slice(0, 6)
            .map(
                (a) => `
            <div class="finding" style="font-size:12px;align-items:flex-start">
                <span><b>${esc(a.patientName)}</b><span class="cell-sub">${esc(a.doctorName)} · ${esc(a.date)} · ${esc(a.mode)}</span></span>
                <span class="pill">${esc(a.status)}</span>
            </div>`
            )
            .join("");
    }

    async function submitPatient(event) {
        event.preventDefault();
        try {
            await api("/api/patients", {
                method: "POST",
                body: JSON.stringify({
                    name: $("pName").value,
                    age: $("pAge").value,
                    gender: $("pGender").value,
                    phone: $("pPhone").value,
                    village: $("pVillage").value,
                    diabetesYears: $("pYears").value,
                    hba1c: $("pHba1c").value,
                    drLevel: $("pLevel").value,
                    notes: $("pNotes").value,
                }),
            });
            $("patientForm").reset();
            window.showToast("Patient added ✓");
            loadPatients();
        } catch (e) {
            window.showToast(e.message);
        }
    }

    /* =====================================================
       Chatbot
       ===================================================== */
    const chat = { history: [], busy: false, started: false };

    function addMessage(text, who) {
        const div = document.createElement("div");
        div.className = "msg " + who;
        div.textContent = text;
        $("chatBody").appendChild(div);
        $("chatBody").scrollTop = $("chatBody").scrollHeight;
        return div;
    }

    function toggleChat(forceOpen) {
        const panel = $("chatPanel");
        const open = forceOpen !== undefined ? forceOpen : !panel.classList.contains("open");
        panel.classList.toggle("open", open);
        const ping = document.querySelector(".chat-fab .ping");
        if (ping) ping.style.display = "none";
        if (open) {
            if (!chat.started) {
                chat.started = true;
                addMessage(
                    "Hello! 👋 I'm the RetinaCare Assistant. I can explain diabetic retinopathy, guide you through this screening tool, or help you find a specialist doctor.",
                    "bot"
                );
            }
            $("chatInput").focus();
        }
    }

    async function sendChat(text) {
        text = (text || "").trim();
        if (!text || chat.busy) return;
        chat.busy = true;
        $("chatSend").disabled = true;
        $("chatInput").value = "";

        addMessage(text, "user");
        chat.history.push({ role: "user", content: text });

        const typing = document.createElement("div");
        typing.className = "msg bot typing";
        typing.innerHTML = "<span></span><span></span><span></span>";
        $("chatBody").appendChild(typing);
        $("chatBody").scrollTop = $("chatBody").scrollHeight;

        try {
            const data = await api("/api/chat", {
                method: "POST",
                body: JSON.stringify({ messages: chat.history }),
            });
            typing.remove();
            addMessage(data.reply, "bot");
            chat.history.push({ role: "assistant", content: data.reply });
        } catch (e) {
            typing.remove();
            addMessage("Sorry, I could not reach the server. Please make sure it is running (npm start).", "bot");
            chat.history.pop(); // drop the unanswered question
        }

        chat.busy = false;
        $("chatSend").disabled = false;
        $("chatInput").focus();
    }

    /* =====================================================
       Wire everything up
       ===================================================== */
    document.addEventListener("DOMContentLoaded", function () {
        // doctors
        ["doctorSearch", "doctorSpecialty", "doctorTele"].forEach((id) => {
            $(id).addEventListener("input", renderDoctors);
            $(id).addEventListener("change", renderDoctors);
        });
        $("bookingForm").addEventListener("submit", submitBooking);
        $("bookCancel").addEventListener("click", closeBooking);
        $("bookPatientSelect").addEventListener("change", fillBookingFromPatient);
        $("bookingModal").addEventListener("click", (e) => {
            if (e.target === $("bookingModal")) closeBooking();
        });

        // patients
        $("patientForm").addEventListener("submit", submitPatient);
        $("patientSearch").addEventListener("input", renderPatients);
        $("patientFilter").addEventListener("change", renderPatients);

        // chatbot
        $("chatFab").addEventListener("click", () => toggleChat());
        $("chatClose").addEventListener("click", () => toggleChat(false));
        $("chatForm").addEventListener("submit", (e) => {
            e.preventDefault();
            sendChat($("chatInput").value);
        });
        document.querySelectorAll(".chip").forEach((chip) =>
            chip.addEventListener("click", () => sendChat(chip.dataset.q))
        );
    });
})();
