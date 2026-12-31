# SubShelf

[![Stars](https://img.shields.io/github/stars/RedKaiser505/SubShelf?style=flat-square)](https://github.com/RedKaiser505/SubShelf/stargazers)
[![Last Commit](https://img.shields.io/github/last-commit/RedKaiser505/SubShelf?style=flat-square)](https://github.com/RedKaiser505/SubShelf/commits/main)
[![Issues](https://img.shields.io/github/issues/RedKaiser505/SubShelf?style=flat-square)](https://github.com/RedKaiser505/SubShelf/issues)

Organize and manage your Reddit subscriptions in a clean, full-stack TypeScript web application built with React 19, Vite, Tailwind CSS v4, Express, Recharts, and the Google Gemini API.

![Social preview banner for SubShelf](docs/assets/social-card.png)

## Table of Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Tech Stack](#tech-stack)
- [Quick Start](#quick-start)
- [Available Scripts](#available-scripts)
- [Project Structure](#project-structure)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Subreddit Organization**: Group, browse, and manage your Reddit subscriptions from a single dashboard.
- **AI Integration**: Built with `@google/genai` to support intelligent organization and categorization workflows.
- **Visual Analytics**: Includes `recharts` for charting and visualizing subscription data.
- **Modern Full-Stack Architecture**: Combines a React 19 + Vite frontend with an Express + TypeScript backend.
- **Clean UI**: Styled with Tailwind CSS v4 and `lucide-react` icons.

## Screenshots

![Social preview banner for SubShelf](docs/assets/social-card.png)

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React, Recharts
- **Backend**: Node.js, Express, TypeScript (`tsx`), Cookie Parser, dotenv
- **AI**: Google GenAI SDK (`@google/genai`)
- **Package Manager**: Bun / npm (`bun.lock` included)

## Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) or [Bun](https://bun.sh/)
- A Google Gemini API key (if using AI features)

### Installation

1. Clone the repository:

```bash
git clone https://github.com/RedKaiser505/SubShelf.git
cd SubShelf
```

2. Install dependencies:

```bash
bun install
```

*(Or use `npm install` if you prefer npm.)*

3. Configure environment variables:

```bash
cp .env.example .env
```

Update `.env` with your required configuration values.

4. Start the development server:

```bash
npm run dev
```

## Available Scripts

- `npm run dev` — Starts the development server with `tsx server.ts`
- `npm run build` — Builds the frontend bundle with `vite build`
- `npm run start` — Runs the production server with `node server.ts`
- `npm run preview` — Previews the production Vite build
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`)
- `npm run clean` — Removes `dist` and `server.js`

## Project Structure

```text
SubShelf/
├── .env.example
├── index.html
├── metadata.json
├── package.json
├── server.ts
├── server/
├── src/
├── tsconfig.json
└── vite.config.ts
```

## Contributing

Contributions are welcome. Feel free to open an issue or submit a pull request against the `main` branch.

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m 'Add your feature'`)
4. Push to the branch (`git push origin feature/your-feature`)
5. Open a Pull Request

## License

No license file is currently specified in this repository. Add a `LICENSE` file if you plan to distribute or accept contributions under specific terms.
