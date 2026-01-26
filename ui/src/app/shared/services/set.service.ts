import {Injectable} from '@angular/core';
import {WebSocketSubject} from "rxjs/internal/observable/dom/WebSocketSubject";
import {NotificationUtilsService} from "@shared/services/notification-utils.service";
import {TranslateService} from "@ngx-translate/core";
import {Router} from "@angular/router";
import {environment} from '../../../environments/environment';
import {SetState} from '@shared/enums/set-state';
import {SetSet} from '../../api/model/setSet';
import {SetruntimePacket} from '../../api/model/setruntimePacket';
import {SetruntimePacketInit} from '../../api/model/setruntimePacketInit';
import {SetruntimePacketError} from '../../api/model/setruntimePacketError';
import {SetruntimePacketType} from '../../api/model/setruntimePacketType';
import {
  SetruntimeBatchStatus,
  SetFetchErrorStep,
  SetruntimePacketFatal,
  SetruntimePacketInventoryBatch,
  SetruntimePacketSet, SetruntimeProgress
} from '../../api';

@Injectable({
  providedIn: 'root'
})
export class SetService {

  // WebSocket connection
  private ws?: WebSocketSubject<any>
  private wsErrorsCount = 0;
  private wsLastError?: Date;
  private intentionalDisconnect = false;

  private runtimeProgress?: SetruntimeProgress = undefined;
  private loading: boolean = false;
  private currentState: SetState = SetState.WAITING_INIT;
  set?: SetSet;

  private packetHistory: { [key: string]: SetruntimePacket } = {};

  constructor(private notificationUtilsService: NotificationUtilsService,
              private translateService: TranslateService,
              private router: Router) {
  }

  getSet(): SetSet | undefined {
    return this.set;
  }

  setState(state: SetState) {
    this.currentState = state;
  }

  getStateLabel() {
    let label = '';
    switch (this.currentState) {
      case SetState.RETRIEVING_DETAILS:
        label = this.translateService.instant('home.search.loading.set');
        break;
      case SetState.RETRIEVING_BRICKS:
        label = this.translateService.instant('home.search.loading.bricks');
        if (this.runtimeProgress && this.runtimeProgress.total !== 0) {
          label += ` (${this.runtimeProgress.done}/${this.runtimeProgress.total})`
        }
        break;
      case SetState.RETRIEVING_PRICES:
        label = this.translateService.instant('home.search.loading.prices');
        if (this.runtimeProgress && this.runtimeProgress.total !== 0) {
          label += ` (${this.runtimeProgress.done}/${this.runtimeProgress.total})`
        }
        break;
      default:
        label = this.translateService.instant('home.search.loading.default');
        break;
    }
    return label;
  }

  isLoading() {
    return this.loading;
  }

  isCompleted() {
    return this.currentState === SetState.COMPLETED;
  }

  init(ws: string) {
    this.connect(ws);
  }

  // TODO: implement reconnect logic

  connect(ws: string): void {
    const url = `${environment.wsUrl}/api/v1/set/details/ws/${ws}`;
    this.ws = new WebSocketSubject<any>(url);

    this.ws.subscribe({
      next: message => this.handleReceivedMessage(message),
      error: error => this.handleReceivedError(error),
      complete: () => {
        if (this.currentState !== SetState.COMPLETED) {
          this.setState(SetState.COMPLETED);
        }
        // Reset the flag
        this.loading = false;
        this.intentionalDisconnect = false;
      }
    });
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.complete();
    }

    this.reset();
  }

  private reset() {
    this.loading = false;
    this.set = undefined;
    this.packetHistory = {};
  }

  private returnToLogin() {
    this.router.navigate(['/']);
  }

  private sendPacket(packet: any) {
    if (!this.ws) {
      return;
    }

    this.generateHash().then(hash => {
      if (!this.ws) {
        return;
      }

      // add hash to packet
      packet.hash = hash;

      // store packet in history
      this.packetHistory[hash] = packet;

      // send packet
      this.ws.next(packet);
    });

  }

  async generateHash(): Promise<string> {
    // In production, use secure crypto API
    if (environment.production) {
      try {
        const now = new TextEncoder().encode(new Date().toISOString());
        const hashBuffer = await crypto.subtle.digest("SHA-256", now);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hashHex = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
        return hashHex.substring(0, 32); // Trim to 32 characters
      } catch (err) {
        console.warn('Crypto API failed, using fallback hash method', err);
        return this.generateFallbackHash();
      }
    }

    // In development or non-secure contexts, use a fallback method
    return this.generateFallbackHash();
  }

  private generateFallbackHash(): string {
    const timestamp = new Date().getTime().toString();
    const random = Math.random().toString(36).substring(2, 15);
    let hash = '';

    // Simple string manipulation to create a pseudo-hash
    for (let i = 0; i < timestamp.length; i++) {
      hash += timestamp.charCodeAt(i).toString(16);
    }

    // Combine with random values
    hash += random;

    // Ensure we return exactly 32 characters
    if (hash.length < 32) {
      hash = hash.padEnd(32, '0');
    }
    return hash.substring(0, 32);
  }

  private handleReceivedError(error: any) {
    this.setState(SetState.WAITING_INIT);

    if (this.wsLastError && new Date().getTime() - this.wsLastError.getTime() < 10000) {
      if (this.wsErrorsCount > 3) {
        this.notificationUtilsService.showToastErrorWithTranslate('checkout.messages.failed.too-many-errors');
        this.disconnect();
        this.returnToLogin();
        return;
      }
    } else {
      this.wsErrorsCount = 0;
      this.notificationUtilsService.showToastErrorWithTranslate('checkout.messages.failed.server-websocket', error);
    }

    this.wsLastError = new Date();
    this.wsErrorsCount++;
    // todo : connect again? how to get ws id again?
    // this.connect();
  }

  private handleReceivedMessage(message: any) {
    const packet = message as SetruntimePacket;

    switch (packet.type) {
      case SetruntimePacketType.PacketTypeInit:
        this.handlePacketInit(packet as SetruntimePacketInit);
        break
      case SetruntimePacketType.PacketTypeSuccess:
        this.handlePacketSuccess(packet as SetruntimePacket);
        break;
      case SetruntimePacketType.PacketTypeError:
        this.handlePacketError(packet as SetruntimePacketError);
        break;
      case SetruntimePacketType.PacketTypeFatal:
        this.handlePacketFatal(packet as SetruntimePacket);
        break;
      case SetruntimePacketType.PacketTypeSet:
        this.handlePacketSet(packet as SetruntimePacketSet);
        break;
      case SetruntimePacketType.PacketTypeInventoryBatch:
        this.handlePacketBatch(packet as SetruntimePacketInventoryBatch);
        break;
      default:
        console.error('Unknown packet type', packet);
    }
  }

  private handlePacketInit(initPacket: SetruntimePacketInit) {
    // set the session
    this.set = initPacket.set;
    this.loading = true
    this.currentState = SetState.INITIALIZED
  }

  private handlePacketSuccess(packet: SetruntimePacket) {
    const foundPacket = this.packetHistory[packet.hash!];
    if (!foundPacket) {
      console.error('Unknown packet error', packet);
      return;
    }

    delete this.packetHistory[packet.hash!];

    switch (foundPacket.type) {
      default:
        break;
    }

  }

  private handlePacketError(packet: SetruntimePacketError) {
    const foundPacket = this.packetHistory[packet.hash!];
    if (!foundPacket) {
      console.error('Unknown packet error', packet);
      return;
    }

    delete this.packetHistory[packet.hash!];

    switch (foundPacket.type) {
      default:
        break;
    }

    switch (packet.code) {
      default:
        break;
    }
  }

  private handlePacketFatal(packet: SetruntimePacketFatal) {
    switch (packet.step) {
      case SetFetchErrorStep.FetchErrorFetchInventory:
      case SetFetchErrorStep.FetchErrorFetchPrices:
        this.loading = false;
        this.notificationUtilsService.showToastErrorWithTranslate('websocket.error.fetch');
        this.disconnect();
        this.returnToLogin();
        break;
      case SetFetchErrorStep.FetchErrorInitCache:
      case SetFetchErrorStep.FetchErrorBatchCache:
      case SetFetchErrorStep.FetchErrorFinalCache:
      default:
        this.loading = false;
        this.notificationUtilsService.showToastErrorWithTranslate('websocket.error.internal');
        this.disconnect();
        this.returnToLogin();
        break;
    }
  }

  private handlePacketSet(packet: SetruntimePacketSet) {
    if (!packet.set) {
      return;
    }
    // TODO : skip if set.bricks
/*    if (!packet.set.bricks)
    this.set = packet.set;*/
    console.log('handlePacketSet', packet)
    this.set = packet.set
  }

  private handlePacketBatch(packet: SetruntimePacketInventoryBatch) {
    // Initialize set bricks array if not present
    if (!this.set) {
      this.set = {};
    }
    if (!this.set.bricks) {
      this.set.bricks = [];
    }

    switch (packet.status) {
      case SetruntimeBatchStatus.BatchStatusBricklinkInventory:
        this.setState(SetState.RETRIEVING_BRICKS)
        this.runtimeProgress = packet.bricksProgress;
        this.set.bricks.push(...(packet.bricks ?? []));
        break;
      case SetruntimeBatchStatus.BatchStatusPickabrickPrices:
        this.setState(SetState.RETRIEVING_PRICES)
        this.runtimeProgress = packet.bricksProgress;
        this.updateBricksWithPrices(packet.bricks ?? []);
        break;
    }
  }

  /**
   * Optimized method to update existing bricks with price information from a batch.
   * Uses a Map for O(1) lookup complexity instead of nested loops.
   */
  private updateBricksWithPrices(batchBricks: Array<any>) {
    if (!this.set?.bricks || batchBricks.length === 0) {
      return;
    }

    // Create a Map for O(1) lookup using main_id as key
    const brickUpdateMap = new Map<string, any>();
    batchBricks.forEach(brick => {
      if (brick.main_id) {
        brickUpdateMap.set(brick.main_id, brick);
      }
    });

    // Update existing bricks with price data
    this.set.bricks.forEach(existingBrick => {
      if (existingBrick.main_id) {
        const updatedBrick = brickUpdateMap.get(existingBrick.main_id);
        if (updatedBrick) {
          // Update price-related fields
          if (updatedBrick.price) {
            existingBrick.price = updatedBrick.price;
          }
          if (updatedBrick.prices) {
            existingBrick.prices = updatedBrick.prices;
          }
        }
      }
    });
  }
}
