# RetinaCare AI – with Chatbot, Specialist Doctors & Patients

## Run it
1. Install Node.js 18+ from https://nodejs.org
2. Open this folder in VS Code (File > Open Folder), then open the terminal (Ctrl + `)
3. `npm install`
4. (Optional, for the AI chatbot) copy `.env.example` to `.env` and put your key in ANTHROPIC_API_KEY
5. `npm start`
6. Open http://localhost:3000  (do NOT double-click index.html – the API needs the server)

## Files
- server.js            backend: API + chatbot
- public/index.html    your original page + new pages, nav buttons, chat widget
- public/extras.css    styles for the new parts
- public/extras.js     logic for doctors, patients, booking, chatbot
- data/*.json          doctors, patients, appointments (edit doctors.json for real data)
