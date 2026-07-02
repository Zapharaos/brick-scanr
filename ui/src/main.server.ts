import { bootstrapApplication, BootstrapContext } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';
import { config } from './app/app.config.server';

// Le `BootstrapContext` fourni par le moteur SSR doit être transmis à
// `bootstrapApplication`, sinon le prerender échoue avec NG0401 « Missing Platform ».
const bootstrap = (context: BootstrapContext) =>
  bootstrapApplication(AppComponent, config, context);

export default bootstrap;
