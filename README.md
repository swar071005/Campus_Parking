# CampusPark – Smart Campus Parking Management System

CampusPark is a web-based campus parking management system designed to simplify vehicle registration, parking slot booking, and parking facility monitoring. It provides separate dashboards for students and security personnel to manage parking operations efficiently.

## Live Portal Links

- **Student Portal:** [Open Student Dashboard](http://127.0.0.1:5500/dashboard.html)
- **Security Office Portal:** [Open Security Dashboard](http://127.0.0.1:5500/security.html)

## Features

### Student Dashboard
- Student registration and login.
- Vehicle registration and management.
- Support for eight vehicle categories.
- View available parking slots.
- Book and cancel parking slots.
- View booking information and parking status.
- Interactive 3D parking map.

### Security Dashboard
- Monitor parking slot availability.
- View parking and booking information.
- Verify vehicle entry and exit.
- Manage parking slot maintenance status.
- Restore slots to available status after maintenance.
- Receive live parking updates.

### Parking Management
- 70 dedicated parking slots across eight vehicle sections.
- Vehicle-category-based parking allocation.
- Real-time updates using WebSockets.
- SQLite database for application data.

## Vehicle Categories

| Vehicle Category | Parking Slots |
|---|---:|
| Motorcycles | 10 |
| Scooters | 10 |
| Mopeds | 10 |
| Electric Two-Wheelers | 10 |
| Hatchbacks | 8 |
| Sedans | 8 |
| SUVs / Jeeps | 7 |
| Electric Cars | 7 |
| **Total** | **70** |

## Technology Stack

**Frontend**
- HTML5
- CSS3
- JavaScript
- Three.js

**Backend**
- Python
- Flask
- Flask-SocketIO
- Flask-CORS

**Database**
- SQLite

**Development Tools**
- Visual Studio Code
- Git and GitHub

## Project Structure

```text
Campus_Parking/
│
├── backend.py
├── requirements.txt
├── database.db
│
├── index.html
├── about.html
├── service.html
├── contact.html
├── trust.html
├── style.css
├── script.js
│
├── dashboard.html
├── dashboard.css
├── dashboard.js
├── parking-map.js
│
├── security.html
├── security.css
└── security.js
```

The database file is generated automatically by the backend when the application starts. It is excluded from version control.

## Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/swar071005/Campus_Parking.git
cd Campus_Parking
```

### 2. Create a virtual environment

```bash
python -m venv .venv
```

### 3. Activate the virtual environment

**Windows PowerShell:**

```powershell
.\.venv\Scripts\Activate.ps1
```

### 4. Install dependencies

```bash
pip install -r requirements.txt
```

### 5. Start the backend

```bash
python backend.py
```

The Flask backend runs at:

`http://127.0.0.1:5000`

### 6. Start the frontend

Open a second terminal in the project directory and run:

```bash
python -m http.server 5500
```

### 7. Access the application

**Student Portal:**

[http://127.0.0.1:5500/dashboard.html](http://127.0.0.1:5500/dashboard.html)

**Security Office Portal:**

[http://127.0.0.1:5500/security.html](http://127.0.0.1:5500/security.html)

## Database

CampusPark uses SQLite to store application information, including:

- User accounts
- Registered vehicles
- Parking slots
- Parking bookings
- Parking activity

The database is initialized automatically when `backend.py` starts.

## Future Enhancements

- Cloud-based backend deployment.
- Automated number plate recognition.
- Mobile-friendly application experience.
- Integration with campus access control systems.
- Advanced parking analytics and reporting.

## Author

**Swar Sawalkar**

GitHub: [@swar071005](https://github.com/swar071005)

---

*CampusPark – Making campus parking smarter and more organized.*
