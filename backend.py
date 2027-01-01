
from flask import Flask, request, jsonify, g
from flask_socketio import SocketIO
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
from functools import wraps
from datetime import datetime, timezone
import sqlite3
import os
import re

app = Flask(__name__)
CORS(app)

socketio = SocketIO(
    app,
    cors_allowed_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500"
    ]
)

DATABASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "database.db")
SECRET_KEY = os.environ.get("CAMPUSPARK_SECRET", "change-this-campuspark-secret")
serializer = URLSafeTimedSerializer(SECRET_KEY)


def get_db():
    conn = sqlite3.connect(DATABASE, timeout=20)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def now():
    return datetime.now(timezone.utc).isoformat()


def init_db():
    conn = get_db()
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'student'
    );

    CREATE TABLE IF NOT EXISTS vehicles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        vehicle_no TEXT NOT NULL UNIQUE,
        vehicle_type TEXT NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS parking_slots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slot_number TEXT NOT NULL UNIQUE,
        zone TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'available'
    );

    CREATE TABLE IF NOT EXISTS bookings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        vehicle_id INTEGER NOT NULL,
        slot_id INTEGER NOT NULL,
        booking_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'booked',
        entry_time TEXT,
        exit_time TEXT,
        FOREIGN KEY(user_id) REFERENCES users(id),
        FOREIGN KEY(vehicle_id) REFERENCES vehicles(id),
        FOREIGN KEY(slot_id) REFERENCES parking_slots(id)
    );


    CREATE TABLE IF NOT EXISTS booking_receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        receipt_number TEXT NOT NULL UNIQUE,
        student_name TEXT NOT NULL,
        student_email TEXT NOT NULL,
        vehicle_no TEXT NOT NULL,
        vehicle_type TEXT NOT NULL,
        slot_number TEXT NOT NULL,
        zone TEXT NOT NULL,
        booking_date TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'booked',
        FOREIGN KEY(booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_booking_slot
    ON bookings(slot_id, status);

    CREATE INDEX IF NOT EXISTS idx_booking_user
    ON bookings(user_id, id);
    """)

    for zone, prefix, count in [
        ("Two Wheeler", "T", 20),
        ("Four Wheeler", "F", 10)
    ]:
        for i in range(1, count + 1):
            conn.execute(
                "INSERT OR IGNORE INTO parking_slots (slot_number, zone) VALUES (?, ?)",
                (f"{prefix}{i:02d}", zone)
            )

    conn.commit()
    socketio.emit("parking_update", {"type": "slots_changed"})
    conn.close()


def create_token(user):
    return serializer.dumps({
        "user_id": user["id"],
        "role": user["role"]
    })


def auth_required(*roles):
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            header = request.headers.get("Authorization", "")

            if not header.startswith("Bearer "):
                return jsonify({"error": "Login required"}), 401

            try:
                data = serializer.loads(header[7:], max_age=86400)
            except (BadSignature, SignatureExpired):
                return jsonify({"error": "Invalid or expired token"}), 401

            conn = get_db()
            user = conn.execute(
                "SELECT id, name, email, role FROM users WHERE id = ?",
                (data.get("user_id"),)
            ).fetchone()
            conn.close()

            if not user:
                return jsonify({"error": "User not found"}), 401

            if roles and user["role"] not in roles:
                return jsonify({"error": "Access denied"}), 403

            g.user = user
            return func(*args, **kwargs)

        return wrapper
    return decorator


def booking_query(where="", params=()):
    conn = get_db()
    rows = conn.execute("""
        SELECT b.*, u.name AS student_name, u.email AS student_email,
               v.vehicle_no, v.vehicle_type,
               s.slot_number, s.zone
        FROM bookings b
        JOIN users u ON u.id = b.user_id
        JOIN vehicles v ON v.id = b.vehicle_id
        JOIN parking_slots s ON s.id = b.slot_id
        """ + where + " ORDER BY b.id DESC", params).fetchall()
    conn.close()
    return [dict(row) for row in rows]


@app.route("/")
def home():
    return jsonify({
        "message": "CampusPark API Running",
        "version": "3.0",
        "status": "success"
    })


@app.route("/api/health")
def health():
    return jsonify({"status": "UP"})


# AUTHENTICATION

@app.route("/api/auth/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if not name or not email or not password:
        return jsonify({"error": "All fields are required"}), 400

    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return jsonify({"error": "Invalid email address"}), 400

    if len(password) < 8:
        return jsonify({"error": "Password must contain at least 8 characters"}), 400

    conn = get_db()
    try:
        cursor = conn.execute(
            "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'student')",
            (name, email, generate_password_hash(password))
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        user = conn.execute(
            "SELECT id, name, email, role FROM users WHERE id = ?",
            (cursor.lastrowid,)
        ).fetchone()

        return jsonify({
            "message": "Registration successful",
            "token": create_token(user),
            "user": dict(user)
        }), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": "Email already registered"}), 409
    finally:
        conn.close()


@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    conn = get_db()
    user = conn.execute(
        "SELECT * FROM users WHERE email = ?", (email,)
    ).fetchone()
    conn.close()

    if not user or not check_password_hash(user["password"], password):
        return jsonify({"error": "Invalid email or password"}), 401

    return jsonify({
        "message": "Login successful",
        "token": create_token(user),
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
            "role": user["role"]
        }
    })


@app.route("/api/auth/me")
@auth_required()
def me():
    return jsonify({"user": dict(g.user)})


@app.route("/api/profile", methods=["PUT"])
@auth_required()
def update_profile():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()

    if not name or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return jsonify({"error": "Enter a valid name and email"}), 400

    conn = get_db()
    try:
        conn.execute(
            "UPDATE users SET name = ?, email = ? WHERE id = ?",
            (name, email, g.user["id"])
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({"message": "Profile updated successfully"})
    except sqlite3.IntegrityError:
        return jsonify({"error": "Email already in use"}), 409
    finally:
        conn.close()


# VEHICLES

@app.route("/api/vehicles", methods=["GET"])
@auth_required()
def my_vehicles():
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM vehicles WHERE user_id = ? ORDER BY id DESC",
        (g.user["id"],)
    ).fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])


@app.route("/api/vehicles", methods=["POST"])
@auth_required("student")
def add_vehicle():
    data = request.get_json(silent=True) or {}
    number = str(data.get("vehicle_no", "")).strip().upper()
    vehicle_type = str(data.get("vehicle_type", "")).strip()

    if not number or vehicle_type not in ("Motorcycles", "Scooters", "Mopeds", "Electric Two-Wheelers", "Hatchbacks", "Sedans", "SUVs / Jeeps", "Electric Cars", "Two Wheeler", "Four Wheeler"):
        return jsonify({"error": "Valid vehicle number and type are required"}), 400

    conn = get_db()
    try:
        cursor = conn.execute(
            "INSERT INTO vehicles (user_id, vehicle_no, vehicle_type) VALUES (?, ?, ?)",
            (g.user["id"], number, vehicle_type)
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({
            "message": "Vehicle registered successfully",
            "vehicle_id": cursor.lastrowid
        }), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": "Vehicle number already registered"}), 409
    finally:
        conn.close()


# PARKING SLOTS

@app.route("/api/slots", methods=["GET"])
def slots():
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM parking_slots ORDER BY zone, slot_number"
    ).fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])


@app.route("/api/slots", methods=["POST"])
@auth_required("admin")
def add_slot():
    data = request.get_json(silent=True) or {}
    number = str(data.get("slot_number", "")).strip().upper()
    zone = str(data.get("zone", "")).strip()

    if not number or zone not in ("Motorcycles", "Scooters", "Mopeds", "Electric Two-Wheelers", "Hatchbacks", "Sedans", "SUVs / Jeeps", "Electric Cars"):
        return jsonify({"error": "Valid slot number and zone required"}), 400

    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO parking_slots (slot_number, zone) VALUES (?, ?)",
            (number, zone)
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({"message": "Slot created"}), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": "Slot already exists"}), 409
    finally:
        conn.close()


@app.route("/api/slots/<int:slot_id>", methods=["PATCH"])
@auth_required("security", "admin")
def update_slot(slot_id):
    data = request.get_json(silent=True) or {}
    status = data.get("status")

    if status not in ("available", "maintenance"):
        return jsonify({"error": "Status must be available or maintenance"}), 400

    conn = get_db()
    try:
        conn.execute("BEGIN IMMEDIATE")

        slot = conn.execute(
            "SELECT * FROM parking_slots WHERE id = ?", (slot_id,)
        ).fetchone()

        if not slot:
            conn.rollback()
            return jsonify({"error": "Slot not found"}), 404

        if slot["status"] == "occupied":
            conn.rollback()
            return jsonify({"error": "Occupied slots cannot be changed"}), 409

        active_booking = conn.execute(
            "SELECT id FROM bookings WHERE slot_id = ? AND status IN ('booked', 'active') LIMIT 1",
            (slot_id,)
        ).fetchone()

        if active_booking:
            conn.rollback()
            return jsonify({"error": "This slot has a pending or active booking and cannot be changed"}), 409

        conn.execute(
            "UPDATE parking_slots SET status = ? WHERE id = ?",
            (status, slot_id)
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({"message": "Slot status updated successfully"})
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

# BOOKINGS

@app.route("/api/bookings", methods=["POST"])
@auth_required("student")
def book_slot():
    data = request.get_json(silent=True) or {}

    try:
        slot_id = int(data.get("slot_id"))
        vehicle_id = int(data.get("vehicle_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid slot_id and vehicle_id required"}), 400

    conn = get_db()
    try:
        conn.execute("BEGIN IMMEDIATE")

        vehicle = conn.execute(
            "SELECT * FROM vehicles WHERE id = ? AND user_id = ?",
            (vehicle_id, g.user["id"])
        ).fetchone()

        slot = conn.execute(
            "SELECT * FROM parking_slots WHERE id = ?", (slot_id,)
        ).fetchone()

        if not vehicle or not slot:
            conn.rollback()
            return jsonify({"error": "Vehicle or slot not found"}), 404

        vehicle_type = vehicle["vehicle_type"]
        slot_zone = slot["zone"]

        compatible_zones = {
            "Two Wheeler": ("Motorcycles", "Scooters", "Mopeds", "Electric Two-Wheelers"),
            "Four Wheeler": ("Hatchbacks", "Sedans", "SUVs / Jeeps", "Electric Cars"),
            "Motorcycles": ("Motorcycles",),
            "Scooters": ("Scooters",),
            "Mopeds": ("Mopeds",),
            "Electric Two-Wheelers": ("Electric Two-Wheelers",),
            "Hatchbacks": ("Hatchbacks",),
            "Sedans": ("Sedans",),
            "SUVs / Jeeps": ("SUVs / Jeeps",),
            "Electric Cars": ("Electric Cars",)
        }

        if slot_zone not in compatible_zones.get(vehicle_type, ()):
            conn.rollback()
            return jsonify({"error": "Vehicle type does not match parking zone"}), 400

        if slot["status"] != "available":
            conn.rollback()
            return jsonify({"error": "Parking slot is not available"}), 409

        booking_time = now()
        cursor = conn.execute(
            "INSERT INTO bookings (user_id, vehicle_id, slot_id, booking_date, status) VALUES (?, ?, ?, ?, 'booked')",
            (g.user["id"], vehicle_id, slot_id, booking_time)
        )

        booking_id = cursor.lastrowid
        receipt_number = f"CP-{booking_id:06d}"

        conn.execute(
            "INSERT INTO booking_receipts (booking_id, user_id, receipt_number, student_name, student_email, vehicle_no, vehicle_type, slot_number, zone, booking_date, issued_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'booked')",
            (
                booking_id, g.user["id"], receipt_number,
                g.user["name"], g.user["email"],
                vehicle["vehicle_no"], vehicle["vehicle_type"],
                slot["slot_number"], slot["zone"],
                booking_time, now()
            )
        )

        conn.execute(
            "UPDATE parking_slots SET status = 'occupied' WHERE id = ?",
            (slot_id,)
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({
            "message": "Parking slot booked successfully",
            "booking_id": booking_id
        }), 201
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@app.route("/api/bookings", methods=["GET"])
@auth_required()
def get_bookings():
    if g.user["role"] == "student":
        return jsonify(booking_query(
            " WHERE b.user_id = ?", (g.user["id"],)
        ))
    return jsonify(booking_query())


@app.route("/api/bookings/<int:booking_id>/receipt", methods=["GET"])
@auth_required()
def get_booking_receipt(booking_id):
    conn = get_db()
    try:
        if g.user["role"] == "student":
            row = conn.execute(
                "SELECT * FROM booking_receipts WHERE booking_id = ? AND user_id = ?",
                (booking_id, g.user["id"])
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT * FROM booking_receipts WHERE booking_id = ?",
                (booking_id,)
            ).fetchone()

        if not row:
            return jsonify({"error": "Receipt not found"}), 404

        return jsonify(dict(row))
    finally:
        conn.close()


@app.route("/api/bookings/<int:booking_id>/cancel", methods=["POST"])
@auth_required("student", "admin")
def cancel_booking(booking_id):
    conn = get_db()
    try:
        conn.execute("BEGIN IMMEDIATE")
        booking = conn.execute(
            "SELECT * FROM bookings WHERE id = ?", (booking_id,)
        ).fetchone()

        if not booking:
            conn.rollback()
            return jsonify({"error": "Booking not found"}), 404

        if g.user["role"] == "student" and booking["user_id"] != g.user["id"]:
            conn.rollback()
            return jsonify({"error": "Access denied"}), 403

        if booking["status"] != "booked":
            conn.rollback()
            return jsonify({"error": "Only pending bookings can be cancelled"}), 400

        conn.execute(
            "UPDATE bookings SET status = 'cancelled' WHERE id = ?",
            (booking_id,)
        )
        conn.execute(
            "UPDATE booking_receipts SET status = 'cancelled' WHERE booking_id = ?",
            (booking_id,)
        )
        conn.execute(
            "UPDATE parking_slots SET status = 'available' WHERE id = ?",
            (booking["slot_id"],)
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({"message": "Booking cancelled successfully"})
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# SECURITY OPERATIONS

@app.route("/api/security/checkin/<int:booking_id>", methods=["POST"])
@auth_required("security", "admin")
def checkin(booking_id):
    conn = get_db()
    try:
        conn.execute("BEGIN IMMEDIATE")
        booking = conn.execute(
            "SELECT * FROM bookings WHERE id = ?", (booking_id,)
        ).fetchone()

        if not booking or booking["status"] != "booked":
            conn.rollback()
            return jsonify({"error": "Invalid or inactive booking"}), 400

        conn.execute(
            "UPDATE bookings SET status = 'active', entry_time = ? WHERE id = ?",
            (now(), booking_id)
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({"message": "Vehicle entry verified"})
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@app.route("/api/security/checkout/<int:booking_id>", methods=["POST"])
@auth_required("security", "admin")
def checkout(booking_id):
    conn = get_db()
    try:
        conn.execute("BEGIN IMMEDIATE")
        booking = conn.execute(
            "SELECT * FROM bookings WHERE id = ?", (booking_id,)
        ).fetchone()

        if not booking or booking["status"] != "active":
            conn.rollback()
            return jsonify({"error": "Vehicle is not currently checked in"}), 400

        conn.execute(
            "UPDATE bookings SET status = 'completed', exit_time = ? WHERE id = ?",
            (now(), booking_id)
        )
        conn.execute(
            "UPDATE parking_slots SET status = 'available' WHERE id = ?",
            (booking["slot_id"],)
        )
        conn.commit()
        socketio.emit("parking_update", {"type": "slots_changed"})
        return jsonify({"message": "Vehicle exit recorded and slot released"})
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@app.route("/api/security/history", methods=["GET"])
@auth_required("security", "admin")
def security_history():
    return jsonify(booking_query(
        " WHERE b.entry_time IS NOT NULL OR b.exit_time IS NOT NULL"
    ))


@app.route("/api/security/parking-status", methods=["GET"])
@auth_required("security", "admin")
def security_parking_status():
    conn = get_db()
    rows = conn.execute("""
        SELECT s.*,
               (SELECT v.vehicle_no
                FROM bookings b JOIN vehicles v ON v.id = b.vehicle_id
                WHERE b.slot_id = s.id AND b.status IN ('booked', 'active')
                ORDER BY b.id DESC LIMIT 1) AS vehicle_no
        FROM parking_slots s
        ORDER BY s.zone, s.slot_number
    """).fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])


@app.route("/api/security/stats", methods=["GET"])
@auth_required("security", "admin")
def security_stats():
    conn = get_db()
    result = {
        "pending": conn.execute(
            "SELECT COUNT(*) FROM bookings WHERE status = 'booked'"
        ).fetchone()[0],
        "inside": conn.execute(
            "SELECT COUNT(*) FROM bookings WHERE status = 'active'"
        ).fetchone()[0],
        "completed": conn.execute(
            "SELECT COUNT(*) FROM bookings WHERE status = 'completed'"
        ).fetchone()[0],
        "total": conn.execute(
            "SELECT COUNT(*) FROM bookings"
        ).fetchone()[0],
        "available_slots": conn.execute(
            "SELECT COUNT(*) FROM parking_slots WHERE status = 'available'"
        ).fetchone()[0],
        "occupied_slots": conn.execute(
            "SELECT COUNT(*) FROM parking_slots WHERE status = 'occupied'"
        ).fetchone()[0]
    }
    conn.close()
    return jsonify(result)


# ADMIN

@app.route("/api/admin/stats")
@auth_required("admin")
def admin_stats():
    conn = get_db()
    result = {
        "students": conn.execute(
            "SELECT COUNT(*) FROM users WHERE role = 'student'"
        ).fetchone()[0],
        "vehicles": conn.execute(
            "SELECT COUNT(*) FROM vehicles"
        ).fetchone()[0],
        "total_slots": conn.execute(
            "SELECT COUNT(*) FROM parking_slots"
        ).fetchone()[0],
        "available_slots": conn.execute(
            "SELECT COUNT(*) FROM parking_slots WHERE status = 'available'"
        ).fetchone()[0],
        "occupied_slots": conn.execute(
            "SELECT COUNT(*) FROM parking_slots WHERE status = 'occupied'"
        ).fetchone()[0],
        "total_bookings": conn.execute(
            "SELECT COUNT(*) FROM bookings"
        ).fetchone()[0]
    }
    conn.close()
    return jsonify(result)


init_db()

if __name__ == "__main__":
    socketio.run(
        app,
        host="127.0.0.1",
        port=5000,
        debug=True,
        allow_unsafe_werkzeug=True
    )