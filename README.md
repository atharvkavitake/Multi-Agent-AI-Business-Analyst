
# Multi-Agent AI Business Analyst & Automated BI System

### *Enterprise-Grade Multi-Agent Artificial Intelligence Platform for Automated Business Intelligence, Exploratory Data Analysis, and Strategic Executive Reporting*

[![Python](https://img.shields.io/badge/Python-3.10%2B-blue.svg?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Pydantic](https://img.shields.io/badge/Pydantic-v2-E92063.svg?logo=pydantic&logoColor=white)](https://docs.pydantic.dev/)
[![Pandas](https://img.shields.io/badge/Pandas-2.2-150458.svg?logo=pandas&logoColor=white)](https://pandas.pydata.org/)
[![Scikit-Learn](https://img.shields.io/badge/Scikit--Learn-1.4-F7931E.svg?logo=scikit-learn&logoColor=white)](https://scikit-learn.org/)
[![Bootstrap](https://img.shields.io/badge/Bootstrap-5.3-7952B3.svg?logo=bootstrap&logoColor=white)](https://getbootstrap.com/)
[![Plotly](https://img.shields.io/badge/Plotly-5.20-3F4F75.svg?logo=plotly&logoColor=white)](https://plotly.com/)
[![ReportLab](https://img.shields.io/badge/ReportLab-4.1-FF6F00.svg)](https://www.reportlab.com/)
[![Tests](https://img.shields.io/badge/Pytest-Automated%20Tests-success.svg?logo=pytest&logoColor=white)](https://pytest.org/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Deployment](https://img.shields.io/badge/Deployed%20on-Render-46E3B7.svg?logo=render&logoColor=white)](https://render.com/)

---

## 🌐 Live Demo & Project Links

<p align="center">
  <a href="https://multi-agent-ai-business-analyst.onrender.com/app/">
    <img src="https://img.shields.io/badge/🚀_Live_Demo-Open_Application-6C63FF?style=for-the-badge" alt="Live Demo"/>
  </a>
  <a href="https://github.com/atharvkavitake/Multi-Agent-AI-Business-Analyst">
    <img src="https://img.shields.io/badge/GitHub-Source_Code-181717?style=for-the-badge&logo=github" alt="GitHub"/>
  </a>
  <a href="https://multi-agent-ai-business-analyst.onrender.com/docs">
    <img src="https://img.shields.io/badge/API-Swagger_Docs-009688?style=for-the-badge&logo=fastapi" alt="API Docs"/>
  </a>
</p>

| Resource | Link |
|---|---|
| 🌐 Live Application | [Open Deployed Application](https://multi-agent-ai-business-analyst.onrender.com/app/) |
| 💻 GitHub Repository | [View Source Code](https://github.com/atharvkavitake/Multi-Agent-AI-Business-Analyst) |
| 📘 API Documentation | [Swagger UI](https://multi-agent-ai-business-analyst.onrender.com/docs) |
| ❤️ Health Check | [API Health Endpoint](https://multi-agent-ai-business-analyst.onrender.com/health) |

**Deployment Architecture:** Render Web Service + Supabase PostgreSQL.

> **Note:** The application is hosted on Render. Availability may depend on the hosting service and free-tier instance state. If the live application is temporarily unavailable, follow the local setup instructions below.

---

## 🌟 Executive Summary & Motivation

Traditional Business Intelligence (BI) dashboards rely on static pre-configured charts or brittle drag-and-drop interfaces that demand significant manual data engineering before any actionable insight emerges. Conversely, modern generative AI prototypes often suffer from **mathematical hallucinations**, inventing metrics out of thin air, or executing risky arbitrary Python code via `eval()` that introduces severe security vulnerabilities.

The **Multi-Agent AI Business Analyst System** bridges this critical divide. Built from the ground up as a production-grade platform, it combines:

1. **Deterministic Statistical Engines:** Verified numerical computations (revenue, margins, anomalies, correlations, growth trajectories) powered by Pandas, NumPy, SciPy, and Scikit-learn.
2. **Specialized Multi-Agent AI Architecture:** 7 purpose-built AI agents orchestrated in a structured pipeline where language models interpret verified mathematical evidence.
3. **Safe Natural Language Query Engine:** A zero-eval Abstract Analytical Query Plan that parses free-form English questions into restricted, schema-validated aggregations.
4. **Automated Executive PDF Generation:** Compilation of professional PDF briefs with KPI tables and prioritized strategic initiatives via ReportLab.
5. **Free-Tier Cloud Deployment:** Designed to use free-tier cloud infrastructure such as Render, Supabase PostgreSQL, and OpenRouter free-tier LLMs.

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    User([Business User / Analyst]) -->|Upload CSV / Excel| UI[Enterprise Responsive UI\nHTML5 + CSS3 + Bootstrap 5]
    UI -->|REST API / Bearer JWT| Gateway[FastAPI Application Gateway\nInput Validation & MIME Filtering]

    subgraph Storage ["Persistence Layer"]
        SQLite[(Local SQLite Dev DB)]
        Supabase[(Supabase PostgreSQL Prod DB)]
    end
    Gateway <--> Storage

    subgraph DataEngine ["Deterministic Computation Engine"]
        Profiler[Column Detector & Quality Scorer]
        KPIEngine[Financial & KPI Calculator]
        OutlierEngine[Multi-Algorithm Anomaly Engine]
        TrendEngine[Temporal Decomposition & Forecasting]
    end
    Gateway --> DataEngine

    subgraph Orchestrator ["Central Multi-Agent Orchestrator"]
        direction TB
        A1[Agent 1: Data Profiling Agent]
        A2[Agent 2: Business Data Analyst Agent]
        A3[Agent 3: Trend Analysis Agent]
        A4[Agent 4: Anomaly Detection Agent]
        A5[Agent 5: Business Strategy Agent]
        A6[Agent 6: Business Report Generation Agent]

        A1 --> A2 --> A3 --> A4 --> A5 --> A6
    end
    DataEngine --> Orchestrator

    subgraph GenAI ["AI Reasoning Layer"]
        LLM1[Primary: Google Gemini]
        LLM2[Fallback: Meta Llama]
        RuleEngine[Deterministic Fallback Engine]
    end
    Orchestrator <--> GenAI

    subgraph OutputEngines ["Output & Presentation Engines"]
        VizEngine[Plotly & Chart.js Visualization Engine]
        ReportLabEngine[ReportLab PDF Compiler]
        QueryAgent[Agent 7: Safe Natural Language Query Engine]
    end
    Orchestrator --> OutputEngines
    OutputEngines --> UI
```

---

## 🤖 The 7 Specialized AI Agents

Every agent operates with structured validation, retry mechanisms, and deterministic fallback logic.

| # | Agent Name | Core Responsibilities | Deterministic Foundation | AI Interpretation |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Data Profiling Agent** | Schema inference, column classification, missingness detection, duplicate identification, and data quality scoring. | Computes non-null counts, distinct cardinality, and data quality scores. | Infers business domain context and recommends analysis avenues. |
| **2** | **Business Data Analyst Agent** | Financial health diagnosis, KPI computation, category margins, and customer/regional performance. | Computes revenue, gross profit, margin %, transaction counts, and correlations. | Contextualizes margin drivers and identifies business patterns. |
| **3** | **Trend Analysis Agent** | Temporal pattern extraction, MoM/QoQ growth calculation, seasonality detection, and forecasting. | Date parsing, time-series resampling, linear slope calculation, and variance checks. | Interprets trends and presents bounded forecasts. |
| **4** | **Anomaly Detection Agent** | Multivariate outlier identification and risk flagging. | IQR, Z-score, and Scikit-learn Isolation Forest. | Explains unusual records and potential business risks. |
| **5** | **Business Strategy Agent** | Converts analytical findings into strategic initiatives. | Synthesizes calculated KPIs, segment profitability gaps, and anomaly flags. | Produces prioritized recommendations with evidence and action steps. |
| **6** | **Business Report Generation Agent** | Consolidates multi-agent outputs into executive reports. | Aggregates structured outputs from Agents 1 through 5. | Drafts executive summaries and report narratives. |
| **7** | **Business Query Agent** | Answers natural language business questions about uploaded datasets. | Uses restricted analytical operations such as sum, mean, groupby, and filter. | Explains calculated facts in natural language. |

---

## 🛡️ Anti-Hallucination & Zero-Eval Security

### 1. Mathematical Anti-Hallucination Philosophy

Generative LLMs are probabilistic language predictors and can be unreliable at arithmetic on large tabular datasets.

In this system:

- **Rule 1:** Language models are not responsible for calculating sums, averages, margins, or counts.
- **Rule 2:** Numerical values originate from Pandas/NumPy computations on dataset data.
- **Rule 3:** The LLM receives pre-computed numerical facts and focuses on explaining and contextualizing them.

### 2. Zero-Eval Safe Analytical Query Engine

Many vulnerable LLM projects execute generated Python code using `exec()` or `eval()`. This can introduce arbitrary code execution risks.

Our **Business Query Agent** utilizes an Abstract Analytical Query Plan:

```json
{
  "operation": "group_by_sum",
  "target_column": "Profit",
  "group_column": "Category",
  "sort_order": "descending",
  "limit": 5
}
```

The FastAPI backend validates target columns against the dataset schema and executes permitted operations through controlled Pandas routines.

---

## 💻 Tech Stack & Engineering Decisions

### Frontend
- **Languages & Frameworks:** HTML5, CSS3, JavaScript (Vanilla ES6+), Bootstrap 5.3.
- **Visualizations:** Chart.js and Plotly.js.
- **Design System:** Responsive interface with Light Mode and Dark Mode support.

### Backend
- **Framework:** Python 3.10+, FastAPI.
- **Validation:** Pydantic V2 and Pydantic Settings.
- **Server:** Uvicorn ASGI server.

### Data Processing & Machine Learning
- **Data Manipulation:** Pandas, NumPy.
- **Machine Learning & Statistics:** Scikit-learn, SciPy.
- **Spreadsheet Parsing:** OpenPyXL.

### AI & LLM Orchestration
- **API Client:** HTTPX.
- **Model Providers:** OpenRouter API and optional local Ollama instances.
- **Resilience:** Deterministic rule-based fallback engine.

### Document & Report Generation
- **Compiler:** ReportLab for PDF generation.

### Database & Security
- **Database:** SQLite for local development and Supabase PostgreSQL for cloud persistence.
- **ORM:** SQLAlchemy.
- **Security:** Bcrypt password hashing, JWT authentication, and CORS configuration.

---

## 🚀 Quick Start & Local Setup

### Prerequisites

- Python 3.10 or 3.11 installed.
- Git installed.

### 1. Clone the Repository

```powershell
git clone https://github.com/atharvkavitake/Multi-Agent-AI-Business-Analyst.git

cd Multi-Agent-AI-Business-Analyst
```

### 2. Create and Activate Virtual Environment

```powershell
# Windows PowerShell
python -m venv venv
.\venv\Scripts\Activate.ps1

# Linux / macOS
python3 -m venv venv
source venv/bin/activate
```

### 3. Install Dependencies

```powershell
pip install --upgrade pip
pip install -r backend/requirements.txt
```

### 4. Configure Environment Variables

Copy `.env.example` to `.env`:

```powershell
# Windows PowerShell
Copy-Item .env.example .env

# Linux / macOS
cp .env.example .env
```

Add your configuration values to `.env`.

An OpenRouter API key may be configured if required by your AI integration. Never commit your `.env` file or expose API keys, database passwords, or secret keys.

### 5. Launch the Server

```powershell
uvicorn backend.app.main:app --reload --port 8000
```

### 6. Open in Browser

- **Enterprise Web UI:** http://localhost:8000/app/
- **Interactive Swagger API Docs:** http://localhost:8000/docs
- **Health Check:** http://localhost:8000/health

---

## 🧪 Comprehensive Test Suite

The platform includes an automated Pytest test suite covering unit, integration, security, and failure scenarios.

Run the complete test suite:

```powershell
pytest -v
```

### Test Coverage Highlights

- `test_health.py`: Health checks, CORS validation, and static asset serving.
- `test_datasets.py`: File upload, MIME-type filtering, size limits, and dataset lifecycle.
- `test_analytics.py`: Column detection, data quality scoring, business KPIs, segment breakdown, correlations, and anomaly algorithms.
- `test_agents.py`: Specialized AI agent calculations and outputs.
- `test_orchestration.py`: Multi-agent workflow lifecycle and timing.
- `test_visualizations_and_reports.py`: Dynamic visualization, PDF generation, and natural language query processing.
- `test_auth.py`: Password hashing, JWT token lifecycle, and guest session creation.
- `test_failure_scenarios.py`: Corrupted datasets, missing API keys, unauthorized access, and missing resources.

---

## 📂 Project Structure

```text
├── backend/
│   ├── app/
│   │   ├── agents/                     # 7 Specialized AI Agents
│   │   │   ├── base_agent.py
│   │   │   ├── profiling_agent.py
│   │   │   ├── data_analyst_agent.py
│   │   │   ├── trend_agent.py
│   │   │   ├── anomaly_agent.py
│   │   │   ├── strategy_agent.py
│   │   │   ├── report_agent.py
│   │   │   └── query_agent.py
│   │   ├── api/                        # FastAPI REST API Routes
│   │   │   ├── auth.py
│   │   │   ├── datasets.py
│   │   │   ├── analysis.py
│   │   │   ├── chat.py
│   │   │   └── reports.py
│   │   ├── models/                     # SQLAlchemy ORM Models
│   │   │   ├── user.py
│   │   │   ├── dataset.py
│   │   │   ├── analysis.py
│   │   │   ├── agent_result.py
│   │   │   ├── chat_history.py
│   │   │   └── report.py
│   │   ├── orchestration/              # Multi-Agent Workflow
│   │   │   ├── workflow.py
│   │   │   └── orchestrator.py
│   │   ├── schemas/                    # Pydantic Schemas
│   │   ├── services/                   # Core Business Logic
│   │   │   ├── data_service.py
│   │   │   ├── analysis_service.py
│   │   │   ├── visualization_service.py
│   │   │   ├── report_service.py
│   │   │   └── auth_service.py
│   │   ├── utils/                      # Helper Utilities
│   │   ├── config.py
│   │   ├── database.py
│   │   └── main.py
│   ├── requirements.txt
│   └── tests/
├── data/
│   ├── sample_sales.csv
│   ├── uploads/
│   └── reports/
├── docs/
│   ├── architecture.md
│   ├── api_documentation.md
│   └── deployment_guide.md
├── frontend/
│   ├── css/                            # Styles and Themes
│   ├── js/                             # Frontend JavaScript
│   ├── index.html
│   ├── signup.html
│   ├── login.html
│   ├── forgot-password.html
│   ├── reset-password.html
│   ├── profile.html
│   ├── dashboard.html
│   ├── upload.html
│   ├── insights.html
│   ├── chat.html
│   ├── reports.html
│   └── history.html
├── Dockerfile
├── render.yaml
├── Procfile
├── pytest.ini
├── .env.example
├── .gitignore
├── LICENSE
└── README.md
```

---

## 📄 License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

---

## 👨‍💻 Author & Acknowledgments

**Developed by: Atharv Pradeep Kavitake**

B.Tech Artificial Intelligence and Data Science Student.

**Core Technologies:** FastAPI, Python, Pandas, Scikit-learn, ReportLab, OpenRouter, Bootstrap 5.

**GitHub:** [atharvkavitake](https://github.com/atharvkavitake)

**LinkedIn:** [Connect with me](https://www.linkedin.com/in/atharv-kavitake-b30131323/)

---

⭐ If you find this project interesting, consider giving the repository a star!
