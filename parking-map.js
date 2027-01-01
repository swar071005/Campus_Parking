const campusMaps = {};

function updateCampusParkingMap(containerId, slots) {
    const map = campusMaps[containerId];

    if (!map || typeof map.update !== "function") {
        return false;
    }

    map.update(slots);
    return true;
}

function renderCampusParkingMap(containerId, slots, onBook) {
    const container = document.getElementById(containerId);

    if (!container || !window.THREE) {
        if (container) container.textContent = "3D map unavailable. Check your internet connection.";
        return;
    }

    const THREE = window.THREE;
    slots = Array.isArray(slots) ? slots : [];

    if (campusMaps[containerId]?.cleanup) {
        campusMaps[containerId].cleanup();
    }

    container.innerHTML = `
        <div class="campus-map-wrapper satellite-campus">
            <div class="satellite-map">
                <div class="satellite-sidebar">
                    <div class="satellite-brand">
                        <div class="brand-mark">P</div>
                        <div>
                            <strong>CAMPUS<span>PARK</span></strong>
                            <small>Park Smart. Move Easy.</small>
                        </div>
                    </div>
                    <div class="satellite-divider"></div>
                    <div class="satellite-legend">
                        <div><i class="dot available"></i> AVAILABLE</div>
                        <div><i class="dot occupied"></i> OCCUPIED</div>
                        <div><i class="dot maintenance"></i> MAINTENANCE</div>
                    </div>
                    <div class="satellite-divider"></div>
                    <div class="satellite-stats">
                        <div class="stat-row"><span class="stat-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h8"/></svg></span><div><small>Total Bays</small><strong id="${containerId}-total">0</strong></div></div>
                        <div class="stat-row"><span class="stat-icon green"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg></span><div><small>Available</small><strong id="${containerId}-available">0</strong></div></div>
                        <div class="stat-row"><span class="stat-icon red"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h18l-2-6H5zM5 13l-1 5h16l-1-5M7 18v2m10-2v2"/></svg></span><div><small>Occupied</small><strong id="${containerId}-occupied">0</strong></div></div>
                        <div class="stat-row"><span class="stat-icon grey"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 6a5 5 0 0 0-6 6L3 17l4 4 5-5a5 5 0 0 0 6-6l-3 3-4-4z"/></svg></span><div><small>Maintenance</small><strong id="${containerId}-maintenance">0</strong></div></div>
                    </div>
                </div>
                <div class="satellite-live"><i></i> LIVE
                    <button type="button" class="satellite-reset" title="Reset camera"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 1M4 17l2 1a7 7 0 0 0 12.5-3"/></svg></button>
                </div>
                <div class="satellite-campus-label">CAMPUS VIEW <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg></span></div>
                <div class="campus-3d-view"></div>
                <div class="satellite-hint">DRAG TO ROTATE � SCROLL TO ZOOM � SELECT A BAY</div>
            </div>
        </div>
    `;

    const view = container.querySelector(".campus-3d-view");
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#aebdb0");
    scene.fog = new THREE.Fog("#aebdb0", 145, 260);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 350);
    const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance"
    });

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    view.appendChild(renderer.domElement);

    // LIGHTING
    scene.add(new THREE.HemisphereLight(0xf0f5ed, 0x455044, 2.1));

    const sunlight = new THREE.DirectionalLight(0xffe6c5, 2.5);
    sunlight.position.set(-45, 75, 35);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(2048, 2048);
    sunlight.shadow.camera.left = -75;
    sunlight.shadow.camera.right = 75;
    sunlight.shadow.camera.top = 75;
    sunlight.shadow.camera.bottom = -75;
    sunlight.shadow.bias = -0.0002;
    scene.add(sunlight);

    const fillLight = new THREE.DirectionalLight(0xc5d9ff, 0.65);
    fillLight.position.set(35, 35, -40);
    scene.add(fillLight);

    // MATERIALS
    const material = (color, roughness = 0.85, metalness = 0) =>
        new THREE.MeshStandardMaterial({
            color,
            roughness,
            metalness
        });

    const M = {
        grass: material("#607b52"),
        grassDark: material("#425d3c"),
        road: material("#343b3d"),
        asphalt: material("#42494a"),
        concrete: material("#b8b7a9"),
        white: material("#f4f0df"),
        building: material("#c8c4b7"),
        buildingDark: material("#858d89"),
        roof: material("#626c68"),
        glass: material("#527783", 0.3, 0.2),
        tree: material("#315a38"),
        treeLight: material("#497746"),
        trunk: material("#654b35"),
        available: material("#27d477", 0.45),
        occupied: material("#ef4c4c", 0.45),
        maintenance: material("#f59e0b", 0.6),
        tyre: material("#171a1b"),
        window: material("#8ba8ae", 0.3, 0.1)
    };

    function box(parent, x, y, z, w, h, d, mat, shadow = true) {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            mat
        );
        mesh.position.set(x, y, z);
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    function cylinder(parent, x, y, z, radiusTop, radiusBottom, height, mat) {
        const mesh = new THREE.Mesh(
            new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 12),
            mat
        );
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        parent.add(mesh);
        return mesh;
    }

    // GROUND
    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(130, 100),
        M.grass
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // PROCEDURAL GROUND TEXTURE
    const canvas = document.createElement("canvas");
    canvas.width = 2048;
    canvas.height = 1536;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#657d56";
    ctx.fillRect(0, 0, 2048, 1536);

    for (let i = 0; i < 22000; i++) {
        ctx.fillStyle = i % 2
            ? "rgba(220,230,180,.045)"
            : "rgba(15,40,20,.055)";
        ctx.fillRect(
            Math.random() * 2048,
            Math.random() * 1536,
            2 + Math.random() * 6,
            2 + Math.random() * 6
        );
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    ground.material = new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 1
    });

    // ROADS
    function road(x, z, w, d) {
        const r = new THREE.Mesh(
            new THREE.PlaneGeometry(w, d),
            M.road
        );
        r.rotation.x = -Math.PI / 2;
        r.position.set(x, 0.025, z);
        r.receiveShadow = true;
        scene.add(r);
    }

    road(0, 35, 130, 9);
    road(0, -39, 130, 8);
    road(-59, 0, 8, 75);
    road(59, 0, 8, 75);

    // ROAD EDGE MARKINGS
    function roadLine(x, z, w, d) {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(w, d),
            M.white
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 0.045, z);
        scene.add(mesh);
    }

    roadLine(0, 30.8, 130, 0.12);
    roadLine(0, 39.2, 130, 0.12);

    // WALKWAYS
    function walkway(x, z, w, d) {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(w, d),
            M.concrete
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 0.04, z);
        scene.add(mesh);
    }

    walkway(0, -26, 95, 3);
    walkway(0, 25, 95, 3);
    walkway(-34, 0, 3, 45);
    walkway(34, 0, 3, 45);

    // ARCHITECTURAL BUILDINGS
    function createBuilding(x, z, w, d, floors, color) {
        const group = new THREE.Group();
        scene.add(group);

        const height = floors * 2.7;

        const bodyMaterial = material(color);
        const body = box(
            group, x, height / 2 + 0.1, z,
            w, height, d, bodyMaterial
        );

        // Roof slab
        box(group, x, height + 0.22, z,
            w + 0.8, 0.45, d + 0.8, M.roof);

        // Roof structures
        box(group, x - w * 0.23, height + 0.65, z,
            w * 0.2, 0.4, d * 0.35, M.buildingDark, false);

        box(group, x + w * 0.22, height + 0.65, z,
            w * 0.18, 0.4, d * 0.3, M.buildingDark, false);

        // Repeated window bands on front and back
        const windowRows = Math.min(floors, 4);

        for (let row = 0; row < windowRows; row++) {
            const y = 1.5 + row * 2.7;

            for (let col = 0; col < Math.floor(w / 2.5); col++) {
                const wx = x - w / 2 + 1.4 + col * 2.5;

                box(group, wx, y, z + d / 2 + 0.012,
                    1.1, 1.25, 0.045, M.glass, false);

                box(group, wx, y, z - d / 2 - 0.012,
                    1.1, 1.25, 0.045, M.glass, false);
            }
        }

        // Side windows
        for (let row = 0; row < windowRows; row++) {
            const y = 1.5 + row * 2.7;

            for (let col = 0; col < Math.max(1, Math.floor(d / 3)); col++) {
                const wz = z - d / 2 + 1.5 + col * 3;

                box(group, x + w / 2 + 0.012, y, wz,
                    0.045, 1.2, 1.25, M.glass, false);
            }
        }

        // Entrance canopy
        box(group, x, 1.8, z + d / 2 + 1.1,
            Math.min(w * 0.45, 8), 0.22, 2, M.roof);

        // Pillars
        for (const px of [-1, 1]) {
            cylinder(
                group,
                x + px * Math.min(w * 0.18, 3),
                0.9,
                z + d / 2 + 1.1,
                0.13, 0.13, 1.8,
                M.white
            );
        }

        return group;
    }

    createBuilding(-22, -32, 24, 10, 3, "#c8c3b5");
    createBuilding(9, -33, 24, 11, 4, "#b8c0bb");
    createBuilding(39, -17, 15, 13, 2, "#c4c0b2");
    createBuilding(43, 15, 13, 12, 2, "#b5beb7");

    // TREES
    function addTree(x, z, scale = 1) {
        const group = new THREE.Group();
        group.position.set(x, 0, z);
        group.scale.setScalar(scale);

        cylinder(group, 0, 0.85, 0, 0.16, 0.23, 1.7, M.trunk);

        const crown1 = new THREE.Mesh(
            new THREE.SphereGeometry(1.05, 16, 14),
            M.tree
        );
        crown1.position.set(0, 2.0, 0);
        crown1.scale.set(1.1, 0.9, 1.0);
        crown1.castShadow = true;
        group.add(crown1);

        const crown2 = new THREE.Mesh(
            new THREE.SphereGeometry(0.72, 14, 12),
            M.treeLight
        );
        crown2.position.set(-0.32, 2.3, -0.2);
        crown2.castShadow = true;
        group.add(crown2);

        scene.add(group);
    }

    for (let z = -22; z <= 23; z += 7) {
        addTree(-46, z, 1.2);
        addTree(51, z, 1.15);
    }

    for (let x = -45; x <= 48; x += 9) {
        addTree(x, 27, 0.85);
    }

    for (let x = -44; x <= 48; x += 12) {
        addTree(x, -21, 0.8);
    }

    // LANDSCAPE ISLANDS
    for (const z of [-17, -5, 7, 19]) {
        const island = new THREE.Mesh(
            new THREE.BoxGeometry(1.6, 0.18, 3.4),
            M.grassDark
        );
        island.position.set(0, 0.1, z);
        island.receiveShadow = true;
        scene.add(island);

        addTree(0, z, 0.35);
    }

    // PARKING SURFACE
    const parkingSurface = new THREE.Mesh(
        new THREE.PlaneGeometry(61, 44),
        M.asphalt
    );
    parkingSurface.rotation.x = -Math.PI / 2;
    parkingSurface.position.set(0, 0.055, 0);
    parkingSurface.receiveShadow = true;
    scene.add(parkingSurface);

    // ASPHALT SUBTLE DETAIL
    const asphaltCanvas = document.createElement("canvas");
    asphaltCanvas.width = 512;
    asphaltCanvas.height = 512;
    const ac = asphaltCanvas.getContext("2d");

    ac.fillStyle = "#444b4b";
    ac.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 5000; i++) {
        ac.fillStyle = i % 2
            ? "rgba(255,255,255,.035)"
            : "rgba(0,0,0,.07)";
        ac.fillRect(
            Math.random() * 512,
            Math.random() * 512,
            2, 2
        );
    }

    const asphaltTexture = new THREE.CanvasTexture(asphaltCanvas);
    asphaltTexture.wrapS = THREE.RepeatWrapping;
    asphaltTexture.wrapT = THREE.RepeatWrapping;
    asphaltTexture.repeat.set(5, 4);

    parkingSurface.material = new THREE.MeshStandardMaterial({
        map: asphaltTexture,
        roughness: 1
    });

    // CENTRAL DRIVING LANE
    const lane = new THREE.Mesh(
        new THREE.PlaneGeometry(8, 41),
        M.road
    );
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(4, 0.07, 0);
    scene.add(lane);

    // PARKING ZONE DIVIDERS
    function marking(x, z, w, d, color = "#e8e4d6") {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(w, d),
            material(color)
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 0.105, z);
        scene.add(mesh);
    }

    // Direction arrows
    function addArrow(x, z, rotation = 0) {
        const group = new THREE.Group();
        group.position.set(x, 0.12, z);
        group.rotation.y = rotation;

        const shaft = new THREE.Mesh(
            new THREE.BoxGeometry(0.12, 0.025, 1.1),
            M.white
        );
        group.add(shaft);

        const head = new THREE.Mesh(
            new THREE.ConeGeometry(0.38, 0.7, 3),
            M.white
        );
        head.rotation.x = -Math.PI / 2;
        head.position.z = -0.65;
        group.add(head);

        scene.add(group);
    }

    addArrow(4, -10);
    addArrow(4, 10, Math.PI);

    // VEHICLE MODELS
    function createCar(parent, color) {
        const group = new THREE.Group();
        const bodyMat = material(color, 0.32, 0.18);
        const glassMat = material("#283e49", 0.22, 0.25);
        const tyreMat = M.tyre;

        // Main body
        box(group, 0, 0.62, 0, 1.65, 0.48, 3.35, bodyMat);

        // Hood and boot
        box(group, 0, 0.78, 1.08, 1.58, 0.22, 0.9, bodyMat);
        box(group, 0, 0.78, -1.12, 1.58, 0.22, 0.82, bodyMat);

        // Cabin
        box(group, 0, 1.02, -0.12, 1.32, 0.56, 1.75, glassMat);

        // Roof
        box(group, 0, 1.33, -0.12, 1.22, 0.08, 1.45, bodyMat);

        // Wheels
        for (const wx of [-0.86, 0.86]) {
            for (const wz of [-1.05, 1.05]) {
                const wheel = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.26, 0.26, 0.15, 16),
                    tyreMat
                );
                wheel.rotation.z = Math.PI / 2;
                wheel.position.set(wx, 0.32, wz);
                group.add(wheel);
            }
        }

        // Headlights and rear lights
        box(group, -0.48, 0.75, 1.7, 0.35, 0.12, 0.05, M.white, false);
        box(group, 0.48, 0.75, 1.7, 0.35, 0.12, 0.05, M.white, false);

        box(group, -0.48, 0.75, -1.7, 0.3, 0.12, 0.05, M.occupied, false);
        box(group, 0.48, 0.75, -1.7, 0.3, 0.12, 0.05, M.occupied, false);

        parent.add(group);
        return group;
    }

    function createBike(parent, color) {
        const group = new THREE.Group();
        const bikeMat = material(color, 0.35, 0.15);

        for (const z of [-0.75, 0.75]) {
            const wheel = new THREE.Mesh(
                new THREE.TorusGeometry(0.28, 0.075, 10, 18),
                M.tyre
            );
            wheel.rotation.y = Math.PI / 2;
            wheel.position.set(0, 0.35, z);
            group.add(wheel);
        }

        box(group, 0, 0.68, 0, 0.4, 0.35, 0.8, bikeMat);
        box(group, 0, 0.94, -0.18, 0.48, 0.1, 0.38, M.roof);
        box(group, 0, 0.83, 0.52, 0.12, 0.42, 0.1, bikeMat);
        box(group, 0, 1.1, 0.63, 0.7, 0.06, 0.1, M.tyre);

        parent.add(group);
        return group;
    }

    // SLOT LABELS
    function createLabel(text, x, z) {
        const labelCanvas = document.createElement("canvas");
        labelCanvas.width = 512;
        labelCanvas.height = 160;

        const c = labelCanvas.getContext("2d");

        c.fillStyle = "rgba(14,22,20,0.94)";
        c.beginPath();
        c.roundRect(18, 18, 476, 124, 28);
        c.fill();

        c.strokeStyle = "rgba(255,255,255,.8)";
        c.lineWidth = 5;
        c.stroke();

        c.fillStyle = "#ffffff";
        c.font = "bold 110px Arial";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(String(text), 256, 80);

        const labelTexture = new THREE.CanvasTexture(labelCanvas);
        labelTexture.encoding = THREE.sRGBEncoding;

        const sprite = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: labelTexture,
                transparent: true,
                depthTest: false,
                depthWrite: false
            })
        );

        sprite.position.set(x, 0.48, z);
        sprite.scale.set(3.2, 0.98, 1);
        scene.add(sprite);
        return sprite;
    }

    // PARKING BAY GENERATION
    const clickable = [];
    const slotObjects = [];

    function createBay(slot, x, z, isBike, index) {
        const status = String(slot.status || "available").toLowerCase();

        const width = isBike ? 2.35 : 4.4;
        const depth = isBike ? 3.0 : 5.0;

        const group = new THREE.Group();
        group.position.set(x, 0.08, z);
        scene.add(group);

        const statusMaterial =
            status === "available" ? M.available :
            status === "occupied" ? M.occupied :
            M.maintenance;

        // Coloured bay surface
        const floor = new THREE.Mesh(
            new THREE.PlaneGeometry(width, depth),
            new THREE.MeshBasicMaterial({
                color: statusMaterial.color,
                transparent: true,
                opacity: 0.3,
                side: THREE.DoubleSide
            })
        );

        floor.rotation.x = -Math.PI / 2;
        floor.position.y = 0.035;
        floor.userData.slot = slot;
        group.add(floor);
        clickable.push(floor);

        // Bay border
        marking(0, 0, 0, 0); // no-op placeholder for shared marking helper

        const corners = [
            [-width / 2, -depth / 2],
            [width / 2, -depth / 2],
            [width / 2, depth / 2],
            [-width / 2, depth / 2]
        ];

        for (let i = 0; i < 4; i++) {
            const a = corners[i];
            const b = corners[(i + 1) % 4];

            const dx = b[0] - a[0];
            const dz = b[1] - a[1];
            const len = Math.hypot(dx, dz);

            const edge = box(
                group,
                (a[0] + b[0]) / 2,
                0.09,
                (a[1] + b[1]) / 2,
                Math.abs(dx) > 0 ? len : 0.065,
                0.035,
                Math.abs(dz) > 0 ? len : 0.065,
                M.white,
                false
            );
        }

        // Status strip
        const statusStrip = box(
            group,
            0, 0.12, depth / 2 - 0.13,
            width * 0.65, 0.06, 0.13,
            statusMaterial,
            false
        );

        // Bay number
        const label = createLabel(
            slot.slot_number || "",
            x,
            z + depth * 0.25
        );

        // Vehicle for occupied bay
        let vehicle = null;

        if (status === "occupied") {
            const colors = isBike
                ? ["#c83e36", "#253f62", "#d6a43a", "#dedede"]
                : ["#a83d34", "#355d7c", "#d5d8d4", "#343b48"];

            const vehicleColor = colors[index % colors.length];

            vehicle = isBike
                ? createBike(group, vehicleColor)
                : createCar(group, vehicleColor);

            vehicle.position.y = 0.12;
        }

        slotObjects.push({
            slot,
            group,
            floor,
            statusStrip,
            label,
            vehicle,
            isBike,
            index,
            x,
            z
        });
    }


    // EIGHT DEDICATED PARKING SECTIONS

    function createSectionLabel(text, x, z) {
        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 180;

        const ctx = canvas.getContext("2d");

        ctx.fillStyle = "rgba(8, 18, 27, 0.96)";
        ctx.beginPath();
        ctx.roundRect(10, 10, 1004, 160, 28);
        ctx.fill();

        ctx.strokeStyle = "#d9ad55";
        ctx.lineWidth = 7;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 88px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text.toUpperCase(), 512, 90, 960);

        const texture = new THREE.CanvasTexture(canvas);
        texture.encoding = THREE.sRGBEncoding;

        const sprite = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: texture,
                transparent: true,
                depthTest: false,
                depthWrite: false
            })
        );

        sprite.position.set(x, 3.0, z);
        sprite.scale.set(11.5, 2.1, 1);
        scene.add(sprite);

        return sprite;
    }

    const sectionLayouts = {
        "Motorcycles": {
            bike: true,
            x: -23,
            z: -11
        },
        "Scooters": {
            bike: true,
            x: -11.5,
            z: -11
        },
        "Mopeds": {
            bike: true,
            x: -23,
            z: 11
        },
        "Electric Two-Wheelers": {
            bike: true,
            x: -11.5,
            z: 11
        },
        "Hatchbacks": {
            bike: false,
            x: 15,
            z: -11
        },
        "Sedans": {
            bike: false,
            x: 25.5,
            z: -11
        },
        "SUVs / Jeeps": {
            bike: false,
            x: 15,
            z: 11
        },
        "Electric Cars": {
            bike: false,
            x: 25.5,
            z: 11
        }
    };

    Object.entries(sectionLayouts).forEach(([sectionName, layout]) => {
        const sectionSlots = slots
            .filter(slot => slot.section === sectionName)
            .sort((a, b) =>
                String(a.slot_number).localeCompare(
                    String(b.slot_number),
                    undefined,
                    { numeric: true }
                )
            );

        createSectionLabel(sectionName, layout.x, layout.z);

        sectionSlots.forEach((slot, i) => {
            let x;
            let z;

            if (layout.bike) {
                // Two rows of five motorcycle bays.
                const row = Math.floor(i / 5);
                const col = i % 5;

                x = layout.x - 1.55 + row * 3.1;
                z = layout.z - 7 + col * 3.5;
            } else {
                // Two rows of four car bays.
                const row = Math.floor(i / 4);
                const col = i % 4;

                x = layout.x - 2.8 + row * 5.6;
                z = layout.z - 7.5 + col * 5.0;
            }

            createBay(
                slot,
                x,
                z,
                layout.bike,
                i
            );
        });

        console.log(
            `[CampusPark] ${sectionName}: ${sectionSlots.length} bays rendered`
        );
    });

    console.log(
        `[CampusPark] Total physical bays rendered: ${slotObjects.length}`
    );

    // CAMERA
    let angle = 0.68;
    let elevation = 0.85;
    let distance = 112;

    const target = new THREE.Vector3(0, 0, 0);

    function updateCamera() {
        const horizontal = distance * Math.cos(elevation);

        camera.position.set(
            target.x + horizontal * Math.sin(angle),
            target.y + distance * Math.sin(elevation),
            target.z + horizontal * Math.cos(angle)
        );

        camera.lookAt(target);
    }

    function resetCamera() {
        angle = 0.68;
        elevation = 0.85;
        distance = 112;
        updateCamera();
    }

    updateCamera();

    container.querySelector(".satellite-reset")
        .addEventListener("click", resetCamera);

    // MOUSE / TOUCH CONTROLS
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    renderer.domElement.style.touchAction = "none";

    renderer.domElement.addEventListener("pointerdown", e => {
        dragging = true;
        moved = false;

        lastX = downX = e.clientX;
        lastY = downY = e.clientY;

        renderer.domElement.setPointerCapture(e.pointerId);
    });

    renderer.domElement.addEventListener("pointermove", e => {
        if (!dragging) return;

        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;

        if (
            Math.abs(e.clientX - downX) +
            Math.abs(e.clientY - downY) > 5
        ) {
            moved = true;
        }

        angle -= dx * 0.005;
        elevation = Math.max(
            0.35,
            Math.min(1.25, elevation + dy * 0.003)
        );

        lastX = e.clientX;
        lastY = e.clientY;

        updateCamera();
    });

    renderer.domElement.addEventListener("pointerup", e => {
        if (!dragging) return;
        dragging = false;

        if (moved) return;

        const rect = renderer.domElement.getBoundingClientRect();

        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(pointer, camera);

        const hits = raycaster.intersectObjects(clickable, false);

        if (!hits.length) return;

        const slot = hits[0].object.userData.slot;
        const status = String(slot.status || "").toLowerCase();

        if (status === "available" && typeof onBook === "function") {
            onBook(Number(slot.id));
        } else {
            alert(
                `${slot.slot_number} is ${status.toUpperCase()}`
            );
        }
    });

    renderer.domElement.addEventListener("pointercancel", () => {
        dragging = false;
    });

    renderer.domElement.addEventListener("wheel", e => {
        e.preventDefault();

        distance = Math.max(
            52,
            Math.min(135, distance + e.deltaY * 0.045)
        );

        updateCamera();
    }, { passive: false });

    // LIVE DATABASE COUNTERS
    const count = status =>
        slots.filter(s =>
            String(s.status || "").toLowerCase() === status
        ).length;

    container.querySelector(`#${containerId}-total`).textContent = slots.length;
    container.querySelector(`#${containerId}-available`).textContent = count("available");
    container.querySelector(`#${containerId}-occupied`).textContent = count("occupied");
    container.querySelector(`#${containerId}-maintenance`).textContent = count("maintenance");

    // RESPONSIVE RENDERING
    let stopped = false;
    let animationId;
    let resizeObserver;

    function resize() {
        const width = view.clientWidth;
        const height = view.clientHeight;

        if (!width || !height) return;

        camera.aspect = width / height;
        camera.updateProjectionMatrix();

        renderer.setSize(width, height);
    }

    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(view);
    resize();

    function animate() {
        if (stopped) return;

        renderer.render(scene, camera);
        animationId = requestAnimationFrame(animate);
    }

    animate();

    // LIVE SLOT UPDATES WITHOUT REBUILDING THE 3D SCENE
    campusMaps[containerId] = {
        update(nextSlots) {
            const incoming = Array.isArray(nextSlots) ? nextSlots : [];

            const byId = new Map(
                incoming.map(slot => [String(slot.id), slot])
            );

            const byNumber = new Map(
                incoming.map(slot => [String(slot.slot_number), slot])
            );

            function removeVehicle(vehicle, parent) {
                if (!vehicle) return;

                vehicle.traverse(object => {
                    if (object.geometry) object.geometry.dispose();

                    if (object.material) {
                        const materials = Array.isArray(object.material)
                            ? object.material
                            : [object.material];

                        materials.forEach(mat => {
                            if (mat && mat !== M.tyre) mat.dispose();
                        });
                    }
                });

                parent.remove(vehicle);
            }

            slotObjects.forEach(item => {
                const fresh =
                    byId.get(String(item.slot.id)) ||
                    byNumber.get(String(item.slot.slot_number));

                if (!fresh) return;

                item.slot = fresh;
                item.floor.userData.slot = fresh;

                const status = String(fresh.status || "available").toLowerCase();

                const statusMaterial =
                    status === "available" ? M.available :
                    status === "occupied" ? M.occupied :
                    M.maintenance;

                item.floor.material.color.copy(statusMaterial.color);
                item.floor.material.needsUpdate = true;
                item.statusStrip.material = statusMaterial;

                if (status === "occupied" && !item.vehicle) {
                    const colors = item.isBike
                        ? ["#c83e36", "#253f62", "#d6a43a", "#dedede"]
                        : ["#a83d34", "#355d7c", "#d5d8d4", "#343b48"];

                    const vehicleColor = colors[item.index % colors.length];

                    item.vehicle = item.isBike
                        ? createBike(item.group, vehicleColor)
                        : createCar(item.group, vehicleColor);

                    item.vehicle.position.y = 0.12;
                } else if (status !== "occupied" && item.vehicle) {
                    removeVehicle(item.vehicle, item.group);
                    item.vehicle = null;
                }
            });

            const count = status =>
                incoming.filter(slot =>
                    String(slot.status || "").toLowerCase() === status
                ).length;

            const total = container.querySelector(`#${containerId}-total`);
            const available = container.querySelector(`#${containerId}-available`);
            const occupied = container.querySelector(`#${containerId}-occupied`);
            const maintenance = container.querySelector(`#${containerId}-maintenance`);

            if (total) total.textContent = incoming.length;
            if (available) available.textContent = count("available");
            if (occupied) occupied.textContent = count("occupied");
            if (maintenance) maintenance.textContent = count("maintenance");
        },

        cleanup() {
            stopped = true;

            cancelAnimationFrame(animationId);

            if (resizeObserver) {
                resizeObserver.disconnect();
            }

            scene.traverse(obj => {
                if (obj.geometry) {
                    obj.geometry.dispose();
                }

                if (obj.material) {
                    const materials = Array.isArray(obj.material)
                        ? obj.material
                        : [obj.material];

                    materials.forEach(m => {
                        if (m.map) m.map.dispose();
                        m.dispose();
                    });
                }
            });

            texture.dispose();
            asphaltTexture.dispose();
            renderer.dispose();

            if (renderer.domElement.parentNode) {
                renderer.domElement.remove();
            }
        }
    };
}
