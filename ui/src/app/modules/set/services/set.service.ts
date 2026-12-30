import {Injectable} from '@angular/core';
import {WebSocketSubject} from "rxjs/internal/observable/dom/WebSocketSubject";
import {NotificationUtilsService} from "@shared/services/notification-utils.service";
import {TranslateService} from "@ngx-translate/core";
import {Router} from "@angular/router";
import {environment} from '../../../../environments/environment';
import {SetState} from '@modules/set/enums/set-state';
import {BehaviorSubject} from 'rxjs';
import {SetUtils} from '@shared/utils/set';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {
  SetBrick,
  SetExternal, SetFetchErrorStep, SetruntimeBatchStatus, SetruntimePacket,
  SetruntimePacketFatal, SetruntimePacketInit,
  SetruntimePacketInventoryBatch, SetruntimePacketSet,
  SetruntimePacketThrottleStatus, SetruntimePacketType,
  ThrottleState, WsruntimeProgress
} from '@core/api';

export interface ThrottleStatus {
  state: ThrottleState;
  resumeAt?: number;
}

interface SetSession {
  wsId: string;
  ws: WebSocketSubject<any>;
  /** Consecutive connection failures, reset as soon as the server answers */
  wsErrorsCount: number;
  runtimeProgress?: WsruntimeProgress;
  loading: boolean;
  currentState: SetState;
  set?: SetExternal;
  setSubject: BehaviorSubject<SetExternal | undefined>;
  stateSubject: BehaviorSubject<SetState>;
  progressSubject: BehaviorSubject<WsruntimeProgress | undefined>;
  throttleSubject: BehaviorSubject<ThrottleStatus>;
  etaSubject: BehaviorSubject<number | undefined>;
  bricksMap: Map<string, SetBrick>;
}

const MAX_WS_ERRORS = 3;
const WS_RETRY_DELAY_MS = 1000;

const NORMAL_THROTTLE: ThrottleStatus = { state: ThrottleState.StateNormal };

@Injectable({
  providedIn: 'root'
})
export class SetService {

  // Map of active WebSocket sessions by websocket ID
  private sessions: Map<string, SetSession> = new Map();

  constructor(private notificationUtilsService: NotificationUtilsService,
              private translateService: TranslateService,
              private router: Router,
              private localeService: LocaleService,
              private analytics: AnalyticsService) {
  }

  /**
   * Get the set data observable for a specific WebSocket session
   */
  getSet$(wsId: string): BehaviorSubject<SetExternal | undefined> {
    const session = this.sessions.get(wsId);
    if (!session) {
      // Return empty subject if session doesn't exist
      return new BehaviorSubject<SetExternal | undefined>(undefined);
    }
    return session.setSubject;
  }

  /**
   * Get the current set data synchronously (for backward compatibility)
   */
  getSet(wsId?: string): SetExternal | undefined {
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
  getProgress$(wsId: string): BehaviorSubject<WsruntimeProgress | undefined> {
    const session = this.sessions.get(wsId);
    if (!session) {
      return new BehaviorSubject<WsruntimeProgress | undefined>(undefined);
    }
    return session.progressSubject;
  }

  /**
   * Get the upstream throttling status observable for a specific WebSocket session
   */
  getThrottle$(wsId: string): BehaviorSubject<ThrottleStatus> {
    const session = this.sessions.get(wsId);
    if (!session) {
      return new BehaviorSubject<ThrottleStatus>(NORMAL_THROTTLE);
    }
    return session.throttleSubject;
  }

  private resetThrottle(wsId: string) {
    const session = this.sessions.get(wsId);
    if (session) {
      session.throttleSubject.next(NORMAL_THROTTLE);
    }
  }

  /**
   * Get the estimated-remaining-time observable (in seconds) for a specific WebSocket session.
   * Emits undefined when no estimate is available (unknown / 0).
   */
  getEta$(wsId: string): BehaviorSubject<number | undefined> {
    const session = this.sessions.get(wsId);
    if (!session) {
      return new BehaviorSubject<number | undefined>(undefined);
    }
    return session.etaSubject;
  }

  private setState(wsId: string, state: SetState) {
    const session = this.sessions.get(wsId);
    if (session) {
      session.currentState = state;
      session.stateSubject.next(state);
    }
  }

  // Accessor methods for session

  getStateLabel(wsId?: string, state?: SetState, progress?: WsruntimeProgress) {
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

    // Create new session
    const session: SetSession = {
      wsId,
      ws: this.createSocket(wsId),
      wsErrorsCount: 0,
      loading: false,
      currentState: SetState.WAITING_INIT,
      setSubject: new BehaviorSubject<SetExternal | undefined>(undefined),
      stateSubject: new BehaviorSubject<SetState>(SetState.WAITING_INIT),
      progressSubject: new BehaviorSubject<WsruntimeProgress | undefined>(undefined),
      throttleSubject: new BehaviorSubject<ThrottleStatus>(NORMAL_THROTTLE),
      etaSubject: new BehaviorSubject<number | undefined>(undefined),
      bricksMap: new Map<string, SetBrick>(),
    };

    this.sessions.set(wsId, session);
    this.listen(wsId, session);
  }

  private createSocket(wsId: string): WebSocketSubject<any> {
    return new WebSocketSubject<any>(`${environment.wsUrl}/api/v1/set/details/ws/${wsId}`);
  }

  private listen(wsId: string, session: SetSession): void {
    session.ws.subscribe({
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
      if (session) {
        // Clear any lingering throttling banner / ETA before tearing down the session
        session.throttleSubject.next(NORMAL_THROTTLE);
        session.etaSubject.next(undefined);
      }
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

  private home() {
    this.router.navigate([this.localeService.getUrlPath()]);
  }

  // Handle incoming WebSocket packets

  private handleReceivedError(wsId: string, error: any) {
    const session = this.sessions.get(wsId);
    if (!session) {
      return;
    }

    this.setState(wsId, SetState.WAITING_INIT);

    if (session.wsErrorsCount >= MAX_WS_ERRORS) {
      this.analytics.track('ws-error', { reason: 'too-many-errors' });
      this.notificationUtilsService.showToastErrorWithTranslate('shared.errors.too-many-errors');
      this.disconnect(wsId);
      this.home();
      return;
    }
    if (session.wsErrorsCount === 0) {
      this.notificationUtilsService.showToastErrorWithTranslate('shared.websocket.error.failed', error);
    }

    // Reopen the socket within the same session: the page is subscribed to its subjects
    const delay = WS_RETRY_DELAY_MS * 2 ** session.wsErrorsCount;
    session.wsErrorsCount++;
    setTimeout(() => {
      if (this.sessions.get(wsId) !== session) return; // disconnected in the meantime
      session.ws = this.createSocket(wsId);
      this.listen(wsId, session);
    }, delay);
  }

  private handleReceivedMessage(wsId: string, message: any) {
    const packet = message as SetruntimePacket;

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
      case SetruntimePacketType.PacketTypeThrottleStatus:
        this.handlePacketThrottle(wsId, packet as SetruntimePacketThrottleStatus);
        break;
      default:
        console.error('Unknown packet type', packet);
    }
  }

  private handlePacketInit(wsId: string, initPacket: SetruntimePacketInit) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    session.wsErrorsCount = 0;

    // set the session
    session.set = initPacket.set;
    session.loading = true;
    this.setState(wsId, SetState.INITIALIZED);

    // A new fetch session starts with no throttling and no ETA
    this.resetThrottle(wsId);
    session.etaSubject.next(undefined);

    // Populate bricksMap with initial bricks if present
    if (session.set?.bricks) {
      session.bricksMap.clear();
      session.set.bricks.forEach(brick => {
        if (brick.id) {
          session.bricksMap.set(brick.uuid!, brick);
        }
      });
    }

    session.setSubject.next(session.set);
  }

  private handlePacketFatal(wsId: string, packet: SetruntimePacketFatal) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    this.analytics.track('set-fetch-error', { step: String(packet.step ?? '') });

    switch (packet.step) {
      case SetFetchErrorStep.FetchErrorFetchInventory:
      case SetFetchErrorStep.FetchErrorFetchPrices:
        session.loading = false;
        this.notificationUtilsService.showToastErrorWithTranslate('shared.websocket.error.fetch');
        this.disconnect(wsId);
        this.home();
        break;
      case SetFetchErrorStep.FetchErrorInitCache:
      case SetFetchErrorStep.FetchErrorBatchCache:
      case SetFetchErrorStep.FetchErrorFinalCache:
      default:
        session.loading = false;
        this.notificationUtilsService.showToastErrorWithTranslate('shared.websocket.error.internal');
        this.disconnect(wsId);
        this.home();
        break;
    }
  }

  private handlePacketSet(wsId: string, packet: SetruntimePacketSet) {
    const session = this.sessions.get(wsId);
    if (!session || !packet.set) return;

    // If incoming packet has no bricks but session already has bricks, preserve existing bricks
    if (!SetUtils.hasBricks(packet.set) && SetUtils.hasBricks(session.set)) {
      packet.set.bricks = session.set?.bricks ? [...session.set.bricks] : [];
      // console.log('preserved bricks on set packet without bricks:');
    } else if (SetUtils.hasBricks(packet.set)) {
      // Update bricksMap with new bricks from the packet
      session.bricksMap.clear();
      packet.set?.bricks?.forEach(brick => {
        if (brick.id) {
          session.bricksMap.set(brick.uuid!, brick);
        }
      });
    }

    // console.log('bricks', packet.set.bricks?.length);
    // console.log('session', session.set?.price);

    // Create new object reference to trigger change detection
    session.set = { ...packet.set };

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

    // Publish the estimated remaining time for the current phase.
    // etaSeconds is omitted or 0 when unknown -> normalize to undefined (no "0s").
    session.etaSubject.next(packet.etaSeconds && packet.etaSeconds > 0 ? packet.etaSeconds : undefined);

    switch (packet.status) {
      case SetruntimeBatchStatus.BatchStatusBricklinkInventory:

        this.setState(wsId, SetState.RETRIEVING_BRICKS);
        session.runtimeProgress = packet.bricksProgress;
        session.progressSubject.next(session.runtimeProgress);

        // Add or update bricks from the batch
        this.updateOrAddBricksFromBatch(wsId, packet.bricks ?? []);

        // Create a new reference to trigger change detection
        session.set = { ...session.set, bricks: [...session.set.bricks] };
        session.setSubject.next(session.set);
        break;

      case SetruntimeBatchStatus.BatchStatusPickabrickPrices:

        // console.log('batch size', packet);

        this.setState(wsId, SetState.RETRIEVING_PRICES);
        session.runtimeProgress = packet.bricksProgress;
        session.progressSubject.next(session.runtimeProgress);

        // Update existing bricks with price information
        this.updateOrAddBricksFromBatch(wsId, packet.bricks ?? []);

        // Create a new reference to trigger change detection
        session.set = { ...session.set, bricks: [...session.set.bricks] };
        session.setSubject.next(session.set);
        break;
    }
  }

  private handlePacketThrottle(wsId: string, packet: SetruntimePacketThrottleStatus) {
    const session = this.sessions.get(wsId);
    if (!session) return;

    const state = packet.state ?? ThrottleState.StateNormal;

    // A normal (or missing) state always clears the banner
    if (state === ThrottleState.StateNormal) {
      session.throttleSubject.next(NORMAL_THROTTLE);
      return;
    }

    // resumeAt (countdown) is only meaningful for paused / blocked
    const hasCountdown = state === ThrottleState.StatePaused || state === ThrottleState.StateBlocked;

    session.throttleSubject.next({
      state,
      resumeAt: hasCountdown ? packet.resumeAt : undefined,
    });
  }

  /**
   * Updates existing bricks or adds new bricks from a batch.
   * Uses brick.id as the unique identifier to match bricks.
   * Uses the session's bricksMap for O(1) lookup complexity.
   *
   * The map stores references to the same brick objects that are in the array,
   * so updating the brick via the map automatically updates it in the array.
   */
  private updateOrAddBricksFromBatch(wsId: string, batchBricks: Array<SetBrick>) {
    const session = this.sessions.get(wsId);
    if (!session?.set?.bricks || batchBricks.length === 0) {
      return;
    }

    // Process each brick in the batch
    batchBricks.forEach(batchBrick => {
      if (!batchBrick.id) {
        console.warn('Received brick without ID, cannot update or add:', batchBrick);
        return;
      }

      const existingBrick = session.bricksMap.get(batchBrick.uuid!);

      if (existingBrick) {
        // Update the existing brick object in-place with all properties from batchBrick
        // This automatically updates the brick in the array since they share the same reference
        Object.assign(existingBrick, batchBrick);
      } else {
        // Add new brick to the array
        if (session.set?.bricks) {
          session.set.bricks.push(batchBrick);
          // Store reference to the same brick object in the map
          session.bricksMap.set(batchBrick.uuid!, batchBrick);
        }
      }
    });
  }
}
