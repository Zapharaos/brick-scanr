export * from './brick.service';
import { BrickService } from './brick.service';
export * from './marketplace.service';
import { MarketplaceService } from './marketplace.service';
export * from './set.service';
import { SetService } from './set.service';
export const APIS = [BrickService, MarketplaceService, SetService];
