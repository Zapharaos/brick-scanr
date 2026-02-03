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
import {SetruntimePacketType} from '../../api/model/setruntimePacketType';
import {
  SetruntimeBatchStatus,
  SetFetchErrorStep,
  SetruntimePacketFatal,
  SetruntimePacketInventoryBatch,
  SetruntimePacketSet, SetruntimeProgress, SetFetchStatus, SetBrick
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

  // Accessor methods for session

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

  isFetchingPrices(wsId: string) {
    return this.sessions.get(wsId)?.currentState === SetState.RETRIEVING_PRICES;
  }

  isCompleted(wsId: string) {
    return this.sessions.get(wsId)?.currentState === SetState.COMPLETED;
  }

  // Handle WebSocket session lifecycle

  init(wsId: string) {
    this.connect(wsId);
  }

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

  private returnToLogin() {
    this.router.navigate(['/']);
  }


  // Handle incoming WebSocket packets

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
      // TODO
      this.notificationUtilsService.showToastErrorWithTranslate('checkout.messages.failed.server-websocket', error);
    }

    session.wsLastError = new Date();
    session.wsErrorsCount++;
    this.connect(wsId);
  }

  private handleReceivedMessage(wsId: string, message: any) {
    const packet = message as SetruntimePacket;

    console.log(packet.type)

    switch (packet.type) {
      case SetruntimePacketType.PacketTypeInit:
        this.handlePacketInit(wsId, packet as SetruntimePacketInit);
        break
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

    if (packet.set.fetch_status !== SetFetchStatus.FetchStatusCompleted) {
      packet.set.bricks = session.set?.bricks ? [...session.set.bricks] : []
    }

    console.log('handlePacketSet', packet);
    // console.log('bricks', packet.set.bricks?.length);
    // console.log('session', session.set?.price);

    // Preserve calculated values before overwriting with new packet data
    const preservedMissingParts = session.set?.missing_parts;
    const preservedTotalPriceCentAmount = session.set?.total_price?.cent_amount;

    // If price has been set, prepare total price
    if (packet.set.price?.currency !== session.set?.price?.currency) {
      packet.set.total_price = {
        cent_amount: 0,
        currency: packet.set.price?.currency
      }
    }

    // Create new object reference to trigger change detection
    session.set = { ...packet.set };

    // Restore preserved calculated values if they existed
    if (preservedMissingParts !== undefined && preservedMissingParts !== null) {
      session.set.missing_parts = preservedMissingParts;
      console.log('preserved missing_parts:', session.set.missing_parts);
    }
    if (preservedTotalPriceCentAmount !== undefined && session.set.total_price) {
      session.set.total_price.cent_amount = preservedTotalPriceCentAmount;
      console.log('preserved total_price.cent_amount:', session.set.total_price.cent_amount);
    }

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

    /*if (packet.bricks && packet.bricks.length) {
      packet.bricks.forEach((brick: any, idx: number) => {

      });
    }*/

    switch (packet.status) {
      case SetruntimeBatchStatus.BatchStatusBricklinkInventory:
        if (packet.bricks && packet.bricks.length) {
          packet.bricks.forEach((brick: any, idx: number) => {
            if (!brick.quantity || brick.quantity <= 0) {
              console.log('brick with zero quantity', brick);
            }
          })
        }
        this.setState(wsId, SetState.RETRIEVING_BRICKS);
        session.runtimeProgress = packet.bricksProgress;
        session.progressSubject.next(session.runtimeProgress);
        session.set.bricks.push(...(packet.bricks ?? []));

        // On the last batch of inventory, set missing parts count to the total brick count
        if (packet.bricksProgress?.total === packet.bricksProgress?.done) {
          session.set.missing_parts = session.set.bricks.length;
          console.log('initialized missing_parts:', session.set.missing_parts);
        }

        // Create a new reference to trigger change detection
        session.set = { ...session.set, bricks: [...session.set.bricks] };
        session.setSubject.next(session.set);
        break;

      case SetruntimeBatchStatus.BatchStatusPickabrickPrices:
        // Initialize missing_parts on the first price batch if not already set
        if (packet.bricksProgress?.done === 1 && (session.set.missing_parts === undefined || session.set.missing_parts === null)) {
          session.set.missing_parts = session.set.bricks?.length || 0;
          console.log('initialized missing_parts at price fetch start:', session.set.missing_parts);
        }

        console.log('batch size', packet);

        // For each brick with a price
        packet.bricks?.forEach((brick: SetBrick) => {
          if (brick.price && brick.price.cent_amount && brick.price.cent_amount > 0) {
            // Deduce it from missing parts count
            const currentMissingParts = session.set?.missing_parts ?? (session.set?.bricks?.length || 0);
            session.set!.missing_parts = Math.max(0, currentMissingParts - 1);
            console.log('missing parts', session.set!.missing_parts);

            // Add it's price to total price
            if (brick.quantity && session.set?.total_price && session.set.total_price.cent_amount !== undefined) {
              session.set.total_price.cent_amount += brick.quantity * brick.price.cent_amount
              console.log('price', session.set.total_price.cent_amount);
            }
          } else {
            console.log('no price for brick', brick);
          }
        })
        this.setState(wsId, SetState.RETRIEVING_PRICES);
        session.runtimeProgress = packet.bricksProgress;
        session.progressSubject.next(session.runtimeProgress);
        this.updateBricksFromBatch(wsId, packet.bricks ?? []);
        // Create a new reference to trigger change detection
        session.set = { ...session.set, bricks: [...session.set.bricks] };
        session.setSubject.next(session.set);
        break;
    }
  }

  /**
   * Optimized method to update existing bricks with information from a batch.
   * Uses a Map for O(1) lookup complexity instead of nested loops.
   */
  private updateBricksFromBatch(wsId: string, batchBricks: Array<any>) {
    const session = this.sessions.get(wsId);
    if (!session?.set?.bricks || batchBricks.length === 0) {
      return;
    }

    // Create a Map for O(1) lookup using main_id as key
    const brickUpdateMap = new Map<any, any>();
    batchBricks.forEach(brick => {
      if (brick.index !== undefined) {
        brickUpdateMap.set(brick.index, brick);
      }
    });

    // Update existing bricks with price data
    session.set.bricks.forEach(existingBrick => {
      if (existingBrick.index !== undefined) {
        const updatedBrick = brickUpdateMap.get(existingBrick.index);
        if (updatedBrick) {
          // Update price-related fields
          if (updatedBrick.price) {
            existingBrick.price = updatedBrick.price;
          }
          if (updatedBrick.prices) {
            existingBrick.prices = updatedBrick.prices;
          }
          if (updatedBrick.total_price) {
            existingBrick.total_price = updatedBrick.total_price;
          }
          if (updatedBrick.status) {
            existingBrick.status = updatedBrick.status;
          }
          if (updatedBrick.color) {
            existingBrick.color = updatedBrick.color;
          }
          if (updatedBrick.name) {
            existingBrick.name = updatedBrick.name;
          }
        }
      }
    });
  }
}
