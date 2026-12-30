![GitHub License](https://img.shields.io/github/license/Zapharaos/brick-scanr)
![Angular](https://img.shields.io/badge/Angular-21-DD0031?logo=angular&logoColor=white)

**Backend:** [backend](../backend)

# BrickScanr

**BrickScanr** is a modern web application for searching, browsing, and analyzing LEGO® sets and bricks. It provides a comprehensive database with detailed information about LEGO elements, including pricing data, availability, colors, and inventory lists. The application features real-time search, multi-language support, and an intuitive interface for LEGO enthusiasts and collectors.

![landing image](docs/landing.png)

## 🎯 What is BrickScanr?

BrickScanr helps users:
- **Search** for LEGO sets and individual bricks
- **Browse** detailed information about sets including part inventories and instructions
- **Analyze** pricing data
- **Track** brick availability
- **Export** data for personal use or analysis

## 🛠️ Technologies

Built with modern web technologies:

- **Angular 21** - Modern TypeScript-based web framework
- **PrimeNG** - Rich UI component library
- **Tailwind CSS** - Utility-first CSS framework
- **ngx-translate** - Internationalization support
- **RxJS** - Reactive programming

## 🚀 Getting Started

### Prerequisites
- **Node.js**: 18.x or higher
- **pnpm**: 8.x or higher (recommended) or npm

### Installation

1. Clone the repository:
```bash
git clone https://github.com/Zapharaos/brick-scanr.git
cd brick-scanr/ui
```

2. Install dependencies:
```bash
pnpm install
```

## 💻 Development

### Start Development Server

```bash
pnpm start
# or
ng serve
```

The application will be available at `http://localhost:4200/`. The dev server uses hot reload - any changes to source files will automatically refresh the browser.

### Development Environment

The development environment (`src/environments/environment.development.ts`) is configured with:
- **API URL**: `http://localhost:3000`
- **WebSocket URL**: `ws://localhost:3000`
- **Debug Features**: Enabled (e.g., table index visibility)

**Note**: Ensure your backend API is running on port 3000 before starting the development server.

### Code Generation

Generate new components, services, or other Angular artifacts:

```bash
# Generate a new component
ng generate component modules/feature-name/components/component-name

# Generate a new service
ng generate service modules/feature-name/services/service-name

# View all available schematics
ng generate --help
```

### Testing

Run unit tests with Karma:

```bash
pnpm test
# or
ng test
```

Tests are written using Jasmine and run in a Chrome browser instance.

## 🏭 Production

### Building for Production

```bash
pnpm build        # CSR build
pnpm build:ssg    # + prerender (SSG) of public pages
```

> Use **`pnpm build`**, not `ng build` alone — the script regenerates the sitemap + prerender routes first.

Production build artifacts will be generated in the `dist/brick-scanr-ui/` directory. The production build:
- Uses `src/environments/environment.ts` configuration
- Optimizes code for performance (minification, tree-shaking)
- Enables Ahead-of-Time (AOT) compilation
- Applies production-specific settings

**⚠️ Important**: Before building for production, update the API URLs in `src/environments/environment.ts` to point to your production backend.

### Production Environment Configuration

Edit `src/environments/environment.ts`:

```typescript
export const environment = {
  production: true,
  tableSetHideIndex: true,
  apiUrl: 'https://your-production-api.com',
  wsUrl: 'wss://your-production-api.com'
};
```

### Deployment

The [Dockerfile](Dockerfile) builds the prerendered site and serves it with nginx on port 80.

Without Docker, after building, deploy the contents of the `dist/brick-scanr-ui/` directory to your web server or hosting platform (e.g., Nginx, Apache, AWS S3, Netlify, Vercel).

For single-page application routing, ensure your server redirects all requests to `index.html`.

## 🌍 Internationalization

BrickScanr supports multiple languages. Translation files are located in `src/assets/i18n/`, for example:
- `en-US.json` - English (US)
- `fr-FR.json` - French (France)

To add a new language:
1. Create a new JSON file in `src/assets/i18n/` (e.g., `de-DE.json`)
2. Copy the structure from an existing translation file
3. Translate all strings
4. Update the locale configuration in `src/app/core/config/locale.config.ts`

## 🎨 Theming

The application uses PrimeNG with custom Tailwind CSS theming. Theme configurations are located in:
- `src/assets/presets/` - PrimeNG theme presets
- `src/assets/styles/themes.scss` - Custom theme definitions
- `tailwind.config.js` - Tailwind configuration

## 🔧 Configuration Files

| File | Purpose |
|------|---------|
| `angular.json` | Angular CLI and build configuration |
| `tsconfig.json` | TypeScript compiler options |
| `tailwind.config.js` | Tailwind CSS configuration |
| `package.json` | Dependencies and scripts |
| `karma.conf.js` | Testing configuration |

## 📜 Scripts

```bash
pnpm start          # Start development server
pnpm build          # Regenerate sitemap/prerender-routes then build (CSR)
pnpm build:ssg      # + prerender (SSG) of public pages
pnpm test           # Run unit tests
pnpm watch          # Build in watch mode
```

> Use **`pnpm build`**, not `ng build` alone: the script regenerates the sitemap + prerender routes first.

## 🤝 Contributing

Contributions are welcome! Please follow these guidelines:
1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Code Style
- Follow Angular style guide
- Use TypeScript strict mode
- Write unit tests for new features
- Ensure all tests pass before submitting PR

## 📄 License

This project is licensed under the **MIT License** - see the [LICENSE](../LICENSE) file for details.

Copyright (c) 2026 Matthieu FREITAG

## 📚 Additional Resources

- [Angular Documentation](https://angular.dev)
- [Angular CLI Reference](https://angular.dev/tools/cli)
- [PrimeNG Components](https://primeng.org)
- [Tailwind CSS Documentation](https://tailwindcss.com/docs)

## ⚠️ Disclaimer

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this application.

BrickLink® is a trademark of the LEGO Group. This application may use data from BrickLink but is not affiliated with, endorsed by, or sponsored by BrickLink or the LEGO Group.
