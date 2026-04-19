# 🚀 AinoClub Frontend Architecture Showcase

🌐 **Live Platform:** [ainoclub.com](https://ainoclub.com)

> **Disclaimer:** AinoClub is a proprietary, commercial application. To respect intellectual property, this repository does not contain the full source code, backend secrets, or proprietary AI algorithms. It serves as an architectural showcase and portfolio piece demonstrating my frontend engineering contributions.

## 📱 Project Overview
AinoClub is a gamified, AI-powered educational platform that evaluates handwritten student work using Google Vertex AI and Firebase. It provides real-time, pedagogically accurate feedback in multiple languages.

**My Role:** Founder / Chief Full-Stack Developer

### 🎬 Visual Showcase
Click the image below to watch a full demonstration of the AinoClub platform in action:

[![AinoClub Full Guide](https://img.youtube.com/vi/Gpfupbg-lEM/maxresdefault.jpg)](https://www.youtube.com/watch?v=Gpfupbg-lEM&t=14s)

## 🛠️ Tech Stack
* **Framework:** React 18 (TypeScript)
* **Styling:** Tailwind CSS + Lucide Icons
* **State Management:** Zustand & React Context API
* **Backend/BaaS:** Firebase (Auth, Firestore, Cloud Functions)
* **AI Integration:** Google Cloud Vertex AI (Gemini 2.5 Flash/Pro)

## 🧠 Key Architectural Challenges Solved

### 1. The AI Race Condition (Performance Optimization)
**Challenge:** Long-running AI evaluation requests were timing out on the server due to cold starts.
**Solution:** I implemented a `Promise.any()` race condition on the frontend/backend bridge. The system simultaneously queries a "Fast" model and a "Smart" model, accepting the first successful response and cleanly discarding the loser without memory leaks. 

### 2. Multi-Tenant B2B2C Security
**Challenge:** Ensuring parents, students, and teachers had the correct access to academic data without violating Firebase's 10-read limit per evaluation.
**Solution:** Designed a sophisticated RBAC (Role-Based Access Control) system in Firestore, coupled with secure frontend Auth-Swapping to seamlessly transition between Guardian and Warrior profiles.

### 3. Resilient UI State during Network Failures
**Challenge:** Handling malformed JSON responses from the AI.
**Solution:** Built a robust auto-repair utility and fallback UI states (EmptyStateViews) to ensure the app gracefully recovers instead of white-screening.

## 📂 Code Samples Included
Navigate to the `src/` directory to review sanitized code samples:
* `EnhancedSignUpModal.tsx`: Demonstrates complex multi-step state management and UI composition.
* `AuthContext.tsx`: Example of how we handle authentication and manage user state across the application using React's Context API.
* `useQuestSheets.ts`: A custom hook demonstrating reusable, encapsulated logic. This one shows how we handle fetching and managing educational content.
* `enhancedAuthService.ts`: Demonstrates secure, server-authoritative API delegation and robust error handling.

## 📁 Showcase Folder Structure
To provide context on how the application is organized, here is the architectural shell of the project:

```text
/
├── public/
│   ├── index.html
│   └── assets/
├── src/
│   ├── assets/
│   ├── components/
│   │   ├── common/
│   │   │   ├── Button.tsx
│   │   │   └── Modal.tsx
│   │   ├── modules/
│   │   │   ├── OnboardingWizard.tsx
│   │   │   └── UserProfile.tsx
│   │   └── App.tsx
│   ├── contexts/
│   │   └── AuthContext.tsx
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   └── useQuestData.ts
│   ├── services/
│   │   ├── api.ts
│   │   └── authService.ts
│   ├── utils/
│   │   └── helpers.ts
│   ├── views/
│   │   ├── Dashboard.tsx
│   │   └── LoginPage.tsx
│   ├── index.tsx
│   └── types.ts
├── package.json
├── tsconfig.json
└── README.md