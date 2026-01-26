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
import {BehaviorSubject} from 'rxjs';

interface SetSession {
  wsId: string;
  ws: WebSocketSubject<any>;
  wsErrorsCount: number;
  wsLastError?: Date;
  runtimeProgress?: SetruntimeProgress;
  loading: boolean;
  currentState: SetState;
  set?: SetSet;
  packetHistory: { [key: string]: SetruntimePacket };
  setSubject: BehaviorSubject<SetSet | undefined>;
  stateSubject: BehaviorSubject<SetState>;
  progressSubject: BehaviorSubject<SetruntimeProgress | undefined>;
}

@Injectable({
  providedIn: 'root'
})
export class SetService {

  // Map of active WebSocket sessions by websocket ID
  private sessions: Map<string, SetSession> = new Map();

  constructor(private notificationUtilsService: NotificationUtilsService,
              private translateService: TranslateService,
              private router: Router) {
  }

  /**
   * Get the set data observable for a specific WebSocket session
   */
  getSet$(wsId: string): BehaviorSubject<SetSet | undefined> {
    const session = this.sessions.get(wsId);
    if (!session) {
      // Return empty subject if session doesn't exist
      return new BehaviorSubject<SetSet | undefined>(undefined);
    }
    return session.setSubject;
  }

  /**
   * Get the current set data synchronously (for backward compatibility)
   */
  getSet(wsId?: string): SetSet | undefined {
    if (!wsId) {
      // Return the most recent session's set if no wsId specified
      const sessions = Array.from(this.sessions.values());
      return sessions.length > 0 ? sessions[sessions.length - 1].set : undefined;
    }
    return this.sessions.get(wsId)?.set;
  }

  /**
   * Get the state observable for a specific WebSocket session
   */
  getState$(wsId: string): BehaviorSubject<SetState> {
    const session = this.sessions.get(wsId);
    if (!session) {
      return new BehaviorSubject<SetState>(SetState.WAITING_INIT);
    }
    return session.stateSubject;
  }

  /**
   * Get the progress observable for a specific WebSocket session
   */
  getProgress$(wsId: string): BehaviorSubject<SetruntimeProgress | undefined> {
    const session = this.sessions.get(wsId);
    if (!session) {
      return new BehaviorSubject<SetruntimeProgress | undefined>(undefined);
    }
    return session.progressSubject;
  }

  private setState(wsId: string, state: SetState) {
    const session = this.sessions.get(wsId);
    if (session) {
      session.currentState = state;
      session.stateSubject.next(state);
    }
  }

  getStateLabel(wsId?: string, state?: SetState, progress?: SetruntimeProgress) {
    const currentState = state ?? this.sessions.get(wsId || '')?.currentState ?? SetState.WAITING_INIT;
    const currentProgress = progress ?? this.sessions.get(wsId || '')?.runtimeProgress;

    let label = '';
    switch (currentState) {
      case SetState.RETRIEVING_DETAILS:
        label = this.translateService.instant('home.search.loading.set');
        break;
      case SetState.RETRIEVING_BRICKS:
        label = this.translateService.instant('home.search.loading.bricks');
        if (currentProgress && currentProgress.total !== 0) {
          label += ` (${currentProgress.done}/${currentProgress.total})`
        }
        break;
      case SetState.RETRIEVING_PRICES:
        label = this.translateService.instant('home.search.loading.prices');
        if (currentProgress && currentProgress.total !== 0) {
          label += ` (${currentProgress.done}/${currentProgress.total})`
        }
        break;
      default:
        label = this.translateService.instant('home.search.loading.default');
        break;
    }
    return label;
  }

  isLoading(wsId: string) {
    return this.sessions.get(wsId)?.loading ?? false;
  }

  isCompleted(wsId: string) {
    return this.sessions.get(wsId)?.currentState === SetState.COMPLETED;
  }

  init(wsId: string) {
    this.connect(wsId);
  }

  // TODO: implement reconnect logic

  connect(wsId: string): void {
    // Clean up existing session if it exists
    if (this.sessions.has(wsId)) {
      this.disconnect(wsId);
    }

    const url = `${environment.wsUrl}/api/v1/set/details/ws/${wsId}`;
    const ws = new WebSocketSubject<any>(url);

    // Create new session
    const session: SetSession = {
      wsId,
      ws,
      wsErrorsCount: 0,
      loading: false,
      currentState: SetState.WAITING_INIT,
      packetHistory: {},
      setSubject: new BehaviorSubject<SetSet | undefined>(undefined),
      stateSubject: new BehaviorSubject<SetState>(SetState.WAITING_INIT),
      progressSubject: new BehaviorSubject<SetruntimeProgress | undefined>(undefined),
    };

    this.sessions.set(wsId, session);

    ws.subscribe({
      next: message => this.handleReceivedMessage(wsId, message),
      error: error => this.handleReceivedError(wsId, error),
      complete: () => {
        const session = this.sessions.get(wsId);
        if (session && session.currentState !== SetState.COMPLETED) {
          this.setState(wsId, SetState.COMPLETED);
        }
        // Reset the loading flag
        if (session) {
          session.loading = false;
        }
      }
    });
  }

  disconnect(wsId?: string): void {
    if (wsId) {
      // Disconnect specific session
      const session = this.sessions.get(wsId);
      if (session?.ws) {
        session.ws.complete();
      }
      this.sessions.delete(wsId);
    } else {
      // Disconnect all sessions
      this.sessions.forEach((session) => {
        if (session.ws) {
          session.ws.complete();
        }
      });
      this.sessions.clear();
    }
  }

  private reset(wsId: string) {
    const session = this.sessions.get(wsId);
    if (session) {
      session.loading = false;
      session.set = undefined;
      session.packetHistory = {};
      session.setSubject.next(undefined);
    }
  }

  private returnToLogin() {
    this.router.navigate(['/']);
  }

  private sendPacket(wsId: string, packet: any) {
    const session = this.sessions.get(wsId);
    if (!session?.ws) {
      return;
    }

    this.generateHash().then(hash => {
      const session = this.sessions.get(wsId);
      if (!session?.ws) {
        return;
      }

      // add hash to packet
      packet.hash = hash;

      // store packet in history
      session.packetHistory[hash] = packet;

      // send packet
      session.ws.next(packet);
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

  private handleReceivedError(wsId: string, error: any) {
    const session = this.sessions.get(wsId);
    if (!session) {
      return;
    }

    this.setState(wsId, SetState.WAITING_INIT);

    if (session.wsLastError && new Date().getTime() - session.wsLastError.getTime() < 10000) {
      if (session.wsErrorsCount > 3) {
        this.notificationUtilsService.showToastErrorWithTranslate('checkout.messages.failed.too-many-errors');
        this.disconnect(wsId);
        this.returnToLogin();
        return;
      }
    } else {
      session.wsErrorsCount = 0;
      this.notificationUtilsService.showToastErrorWithTranslate('checkout.messages.failed.server-websocket', error);
    }

    session.wsLastError = new Date();
    session.wsErrorsCount++;
    // todo : connect again? how to get ws id again?
    // this.connect(wsId);
  }

  private handleReceivedMessage(wsId: string, message: any) {
    const packet = message as SetruntimePacket;

    switch (packet.type) {
      case SetruntimePacketType.PacketTypeInit:
        this.handlePacketInit(wsId, packet as SetruntimePacketInit);
        break
      case SetruntimePacketType.PacketTypeSuccess:
        this.handlePacketSuccess(wsId, packet as SetruntimePacket);
        break;
      case SetruntimePacketType.PacketTypeError:
        this.handlePacketError(wsId, packet as SetruntimePacketError);
        break;
      case SetruntimePacketType.PacketTypeFatal:
        this.handlePacketFatal(wsId, packet as SetruntimePacketFatal);
        break;
      case SetruntimePacketType.PacketTypeSet:
        this.handlePacketSet(wsId, packet as SetruntimePacketSet);
        break;
      case SetruntimePacketType.PacketTypeInventoryBatch:
        this.handlePacketBatch(wsId, packet as SetruntimePacketInventoryBatch);
        break;
      default:
        console.error('Unknown packet type', packet);
    }
  }

  private handlePacketInit(wsId: string, initPacket: SetruntimePacketInit) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    // set the session
    session.set = initPacket.set;
    session.loading = true;
    this.setState(wsId, SetState.INITIALIZED);
    session.setSubject.next(session.set);
  }

  private handlePacketSuccess(wsId: string, packet: SetruntimePacket) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    const foundPacket = session.packetHistory[packet.hash!];
    if (!foundPacket) {
      console.error('Unknown packet error', packet);
      return;
    }

    delete session.packetHistory[packet.hash!];

    switch (foundPacket.type) {
      default:
        break;
    }
  }

  private handlePacketError(wsId: string, packet: SetruntimePacketError) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    const foundPacket = session.packetHistory[packet.hash!];
    if (!foundPacket) {
      console.error('Unknown packet error', packet);
      return;
    }

    delete session.packetHistory[packet.hash!];

    switch (foundPacket.type) {
      default:
        break;
    }

    switch (packet.code) {
      default:
        break;
    }
  }

  private handlePacketFatal(wsId: string, packet: SetruntimePacketFatal) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    switch (packet.step) {
      case SetFetchErrorStep.FetchErrorFetchInventory:
      case SetFetchErrorStep.FetchErrorFetchPrices:
        session.loading = false;
        this.notificationUtilsService.showToastErrorWithTranslate('websocket.error.fetch');
        this.disconnect(wsId);
        this.returnToLogin();
        break;
      case SetFetchErrorStep.FetchErrorInitCache:
      case SetFetchErrorStep.FetchErrorBatchCache:
      case SetFetchErrorStep.FetchErrorFinalCache:
      default:
        session.loading = false;
        this.notificationUtilsService.showToastErrorWithTranslate('websocket.error.internal');
        this.disconnect(wsId);
        this.returnToLogin();
        break;
    }
  }

  private handlePacketSet(wsId: string, packet: SetruntimePacketSet) {
    const session = this.sessions.get(wsId);
    if (!session || !packet.set) return;

    // TODO : fix because on final packet we lose all bricks but if a user joins late he needs the full set and this is a good way to make sure he isn't missing anything
    console.log('handlePacketSet', packet);
    session.set = packet.set;
    session.setSubject.next(session.set);
  }

  private handlePacketBatch(wsId: string, packet: SetruntimePacketInventoryBatch) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    // Initialize set bricks array if not present
    if (!session.set) {
      session.set = {};
    }
    if (!session.set.bricks) {
      session.set.bricks = [];
    }

    switch (packet.status) {
      case SetruntimeBatchStatus.BatchStatusBricklinkInventory:
        this.setState(wsId, SetState.RETRIEVING_BRICKS);
        session.runtimeProgress = packet.bricksProgress;
        session.progressSubject.next(session.runtimeProgress);
        session.set.bricks.push(...(packet.bricks ?? []));
        session.setSubject.next(session.set);
        break;
      case SetruntimeBatchStatus.BatchStatusPickabrickPrices:
        this.setState(wsId, SetState.RETRIEVING_PRICES);
        session.runtimeProgress = packet.bricksProgress;
        session.progressSubject.next(session.runtimeProgress);
        this.updateBricksWithPrices(wsId, packet.bricks ?? []);
        session.setSubject.next(session.set);
        break;
    }
  }

  /**
   * Optimized method to update existing bricks with price information from a batch.
   * Uses a Map for O(1) lookup complexity instead of nested loops.
   */
  private updateBricksWithPrices(wsId: string, batchBricks: Array<any>) {
    const session = this.sessions.get(wsId);
    if (!session?.set?.bricks || batchBricks.length === 0) {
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
    session.set.bricks.forEach(existingBrick => {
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
