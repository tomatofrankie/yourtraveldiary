import { Trip, ScheduleItem, Expense, ShoppingItem, TravelInfo } from '../types';
import { auth, db } from './firebase';
import { guardMapsLinkSave, mergeSyncedMapsLink, savedMapsLink } from './mapsLink';

export interface SaveOptions { explicitLinkEdit?: boolean }
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  getDoc,
  query,
  where,
} from 'firebase/firestore';

// LocalStorage keys
const KEYS = {
  TRIPS: 'tripplanner_trips',
  SCHEDULES: 'tripplanner_schedules',
  EXPENSES: 'tripplanner_expenses',
  SHOPPING: 'tripplanner_shopping',
  TRAVEL_INFO: 'tripplanner_travel_info',
  CURRENT_TRIP: 'tripplanner_current_trip',
  LAST_SYNC_TIME: 'tripplanner_last_sync_time',
  LAST_SYNC_BY_TRIP: 'tripplanner_last_sync_by_trip',
  NO_INDEX_UNTIL: 'tripplanner_no_index_until',
};

// Generic storage helpers
function getFromStorage<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function saveToStorage<T>(key: string, data: T[]): void {
  localStorage.setItem(key, JSON.stringify(data));
}

function clearAllTripDataFromStorage() {
  saveToStorage(KEYS.TRIPS, []);
  saveToStorage(KEYS.SCHEDULES, []);
  saveToStorage(KEYS.EXPENSES, []);
  saveToStorage(KEYS.SHOPPING, []);
  saveToStorage(KEYS.TRAVEL_INFO, []);
  localStorage.removeItem(KEYS.CURRENT_TRIP);
  localStorage.removeItem(KEYS.LAST_SYNC_TIME);
  localStorage.removeItem(KEYS.LAST_SYNC_BY_TRIP);
}

// Firestore setDoc rejects any field whose value is undefined
// (FirebaseError: Unsupported field value: undefined). Optional fields
// (mapsLinkAuto, googleMapsLink, confirmationNumber, ...) are routinely
// undefined on newly added items, so strip them before EVERY setDoc.
// JSON round-trip drops undefined object fields recursively; local
// storage already behaved this way, which is why items appeared
// locally but never reached Firestore (Info add, 2026-12-18).
function cleanData<T>(data: T): T {
  return JSON.parse(JSON.stringify(data));
}

function getCurrentUserId(): string | null {
  return auth.currentUser?.uid ?? null;
}

// Sync timestamps are per trip: a single global timestamp meant that
// syncing trip A (which stamps "now") made the first sync of a newly
// joined trip B fetch only items changed after that moment, so B's
// existing items never loaded. A trip with no recorded timestamp
// gets a full fetch (0), then incremental fetches after that.
function getLastSyncTimestamp(tripId: string): number {
  try {
    const map = JSON.parse(localStorage.getItem(KEYS.LAST_SYNC_BY_TRIP) ?? '{}') as Record<string, number>;
    const value = Number(map[tripId] ?? 0);
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function setLastSyncTimestamp(tripId: string, timestamp: number): void {
  try {
    const map = JSON.parse(localStorage.getItem(KEYS.LAST_SYNC_BY_TRIP) ?? '{}') as Record<string, number>;
    map[tripId] = timestamp;
    localStorage.setItem(KEYS.LAST_SYNC_BY_TRIP, JSON.stringify(map));
  } catch {
    // ignore storage errors; next sync just does a full fetch
  }
  localStorage.setItem(KEYS.LAST_SYNC_TIME, String(timestamp));
}

// If the composite (tripId, updatedAt) index is missing, every
// incremental query fails first and then falls back to a full fetch,
// doubling the requests on every sync. Remember that per collection
// for a week and go straight to the full fetch; after that, retry the
// incremental query in case the index has been created since.
function incrementalQueryKnownBroken(collectionName: string): boolean {
  try {
    const map = JSON.parse(localStorage.getItem(KEYS.NO_INDEX_UNTIL) ?? '{}') as Record<string, number>;
    return Number(map[collectionName] ?? 0) > Date.now();
  } catch {
    return false;
  }
}

function rememberIncrementalQueryBroken(collectionName: string): void {
  try {
    const map = JSON.parse(localStorage.getItem(KEYS.NO_INDEX_UNTIL) ?? '{}') as Record<string, number>;
    map[collectionName] = Date.now() + 7 * 24 * 60 * 60 * 1000;
    localStorage.setItem(KEYS.NO_INDEX_UNTIL, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function ensureTripOwnership(trip: Trip): Trip {
  const userId = getCurrentUserId();
  return {
    ...trip,
    userId: trip.userId || userId || 'unknown',
    updatedAt: trip.updatedAt ?? Date.now(),
  };
}

function getTripIdsForCurrentUser(): string[] {
  const userId = getCurrentUserId();
  const allTrips = getFromStorage<Trip>(KEYS.TRIPS);
  
  // If no user logged in, allow access to all trips (local mode)
  if (!userId) {
    return allTrips.map((trip) => trip.id);
  }
  
  return allTrips
    .filter((trip) => trip.userId === userId || trip.sharedWith?.includes(userId))
    .map((trip) => trip.id);
}

async function getTripCollectionDocs(collectionName: string, tripId: string, lastSyncTime: number) {
  const baseQuery = query(collection(db, collectionName), where('tripId', '==', tripId));

  if (lastSyncTime <= 0 || incrementalQueryKnownBroken(collectionName)) {
    return { snap: await getDocs(baseQuery), full: true };
  }

  try {
    const snap = await getDocs(query(
      collection(db, collectionName),
      where('tripId', '==', tripId),
      where('updatedAt', '>', lastSyncTime)
    ));
    return { snap, full: false };
  } catch (error: any) {
    const errorText = String(error ?? '');
    const needsIndex = errorText.includes('index') || errorText.includes('FAILED_PRECONDITION') || errorText.includes('failed-precondition');

    if (needsIndex) {
      console.warn(`Firestore index missing for ${collectionName}; falling back to full trip fetch.`);
      rememberIncrementalQueryBroken(collectionName);
      return { snap: await getDocs(baseQuery), full: true };
    }

    throw error;
  }
}

function saveTripToFirestore(trip: Trip): Promise<void> {
  try {
    const safeTrip = ensureTripOwnership(trip);
    const updatedTrip = { ...safeTrip, updatedAt: Date.now() };
    const ref = doc(collection(db, 'trips'), updatedTrip.id);
    // Returned so callers that must not race the write (joining a shared
    // trip, where the next sync queries by sharedWith) can await it.
    // Other callers ignore the promise, as before.
    return setDoc(ref, cleanData(updatedTrip), { merge: true }).catch((e) => {
      console.error('Failed to save trip to Firestore', e);
    });
  } catch (e) {
    console.error('Failed to save trip to Firestore', e);
    return Promise.resolve();
  }
}

function deleteTripFromFirestore(id: string) {
  try {
    const ref = doc(collection(db, 'trips'), id);
    void deleteDoc(ref);
  } catch (e) {
    console.error('Failed to delete trip from Firestore', e);
  }
}

function saveScheduleToFirestore(item: ScheduleItem) {
  try {
    const updatedItem = { ...item, updatedAt: item.updatedAt ?? Date.now() };
    const ref = doc(collection(db, 'schedules'), updatedItem.id);
    void setDoc(ref, cleanData(updatedItem), { merge: true }).catch((e) => {
      console.error('Failed to save schedule to Firestore', e);
    });
  } catch (e) {
    console.error('Failed to save schedule to Firestore', e);
  }
}

function deleteScheduleFromFirestore(id: string) {
  try {
    const ref = doc(collection(db, 'schedules'), id);
    void deleteDoc(ref);
  } catch (e) {
    console.error('Failed to delete schedule from Firestore', e);
  }
}

function saveExpenseToFirestore(expense: Expense) {
  try {
    const updatedExpense = { ...expense, updatedAt: Date.now() };
    const ref = doc(collection(db, 'expenses'), updatedExpense.id);
    void setDoc(ref, cleanData(updatedExpense), { merge: true }).catch((e) => {
      console.error('Failed to save expense to Firestore', e);
    });
  } catch (e) {
    console.error('Failed to save expense to Firestore', e);
  }
}

function deleteExpenseFromFirestore(id: string) {
  try {
    const ref = doc(collection(db, 'expenses'), id);
    void deleteDoc(ref);
  } catch (e) {
    console.error('Failed to delete expense from Firestore', e);
  }
}

function saveShoppingToFirestore(item: ShoppingItem) {
  try {
    const updatedItem = { ...item, updatedAt: Date.now() };
    const ref = doc(collection(db, 'shoppingItems'), updatedItem.id);
    void setDoc(ref, cleanData(updatedItem), { merge: true }).catch((e) => {
      console.error('Failed to save shopping item to Firestore', e);
    });
  } catch (e) {
    console.error('Failed to save shopping item to Firestore', e);
  }
}

function deleteShoppingFromFirestore(id: string) {
  try {
    const ref = doc(collection(db, 'shoppingItems'), id);
    void deleteDoc(ref);
  } catch (e) {
    console.error('Failed to delete shopping item from Firestore', e);
  }
}

function saveTravelInfoToFirestore(info: TravelInfo) {
  try {
    const updatedInfo = { ...info, updatedAt: info.updatedAt ?? Date.now() };
    const ref = doc(collection(db, 'travelInfo'), updatedInfo.id);
    void setDoc(ref, cleanData(updatedInfo), { merge: true }).catch((e) => {
      console.error('Failed to save travel info to Firestore', e);
    });
  } catch (e) {
    console.error('Failed to save travel info to Firestore', e);
  }
}

function deleteTravelInfoFromFirestore(id: string) {
  try {
    const ref = doc(collection(db, 'travelInfo'), id);
    void deleteDoc(ref);
  } catch (e) {
    console.error('Failed to delete travel info from Firestore', e);
  }
}

// --- Public storage APIs (localStorage + Firestore mirror on writes) ---

// Trip operations
export const tripStorage = {
  getAll: (): Trip[] => {
    const userId = getCurrentUserId();
    const trips = getFromStorage<Trip>(KEYS.TRIPS);
    return userId
      ? trips.filter((t) => t.userId === userId || t.sharedWith?.includes(userId))
      : [];
  },

  save: (trip: Trip): Promise<void> => {
    const safeTrip = ensureTripOwnership(trip);
    const trips = getFromStorage<Trip>(KEYS.TRIPS);
    const index = trips.findIndex((t) => t.id === safeTrip.id);
    if (index >= 0) {
      trips[index] = safeTrip;
    } else {
      trips.push(safeTrip);
    }
    saveToStorage(KEYS.TRIPS, trips);
    return saveTripToFirestore(safeTrip);
  },

  delete: (id: string): void => {
    const trips = getFromStorage<Trip>(KEYS.TRIPS).filter((t) => t.id !== id);
    saveToStorage(KEYS.TRIPS, trips);
    deleteTripFromFirestore(id);
  },

  getCurrent: (): string | null => localStorage.getItem(KEYS.CURRENT_TRIP),

  setCurrent: (id: string): void => {
    localStorage.setItem(KEYS.CURRENT_TRIP, id);
  },
};

// Schedule operations
export const scheduleStorage = {
  getAll: (tripId: string): ScheduleItem[] => {
    const tripIds = new Set(getTripIdsForCurrentUser());
    return getFromStorage<ScheduleItem>(KEYS.SCHEDULES).filter(
      (s) => s.tripId === tripId && tripIds.has(s.tripId)
    );
  },

  save: (item: ScheduleItem, opts?: SaveOptions): void => {
    const items = getFromStorage<ScheduleItem>(KEYS.SCHEDULES);
    const index = items.findIndex((i) => i.id === item.id);
    // Monotonic link guard: non-explicit saves (Map auto-link, drag,
    // stale snapshots) can never replace a user's saved Maps link.
    const { item: guarded, blocked } = guardMapsLinkSave(
      index >= 0 ? items[index] : undefined, item, opts?.explicitLinkEdit);
    if (blocked) console.warn('[link-guard] Blocked overwrite of user Google Maps link for schedule', item.id);
    const stamped = { ...guarded, updatedAt: Date.now() };
    if (index >= 0) {
      items[index] = stamped;
    } else {
      items.push(stamped);
    }
    saveToStorage(KEYS.SCHEDULES, items);
    saveScheduleToFirestore(stamped);
  },

  delete: (id: string): void => {
    const items = getFromStorage<ScheduleItem>(KEYS.SCHEDULES).filter((i) => i.id !== id);
    saveToStorage(KEYS.SCHEDULES, items);
    deleteScheduleFromFirestore(id);
  },
};

// Expense operations
export const expenseStorage = {
  getAll: (tripId: string): Expense[] => {
    const tripIds = new Set(getTripIdsForCurrentUser());
    return getFromStorage<Expense>(KEYS.EXPENSES).filter(
      (e) => e.tripId === tripId && tripIds.has(e.tripId)
    );
  },

  save: (expense: Expense): void => {
    const expenses = getFromStorage<Expense>(KEYS.EXPENSES);
    const index = expenses.findIndex((e) => e.id === expense.id);
    if (index >= 0) {
      expenses[index] = expense;
    } else {
      expenses.push(expense);
    }
    saveToStorage(KEYS.EXPENSES, expenses);
    saveExpenseToFirestore(expense);
  },

  delete: (id: string): void => {
    const expenses = getFromStorage<Expense>(KEYS.EXPENSES).filter((e) => e.id !== id);
    saveToStorage(KEYS.EXPENSES, expenses);
    deleteExpenseFromFirestore(id);
  },
};

// Shopping operations
export const shoppingStorage = {
  getAll: (tripId: string): ShoppingItem[] => {
    const tripIds = new Set(getTripIdsForCurrentUser());
    return getFromStorage<ShoppingItem>(KEYS.SHOPPING).filter(
      (s) => s.tripId === tripId && tripIds.has(s.tripId)
    );
  },

  save: (item: ShoppingItem): void => {
    const items = getFromStorage<ShoppingItem>(KEYS.SHOPPING);
    const index = items.findIndex((i) => i.id === item.id);
    if (index >= 0) {
      items[index] = item;
    } else {
      items.push(item);
    }
    saveToStorage(KEYS.SHOPPING, items);
    saveShoppingToFirestore(item);
  },

  delete: (id: string): void => {
    const items = getFromStorage<ShoppingItem>(KEYS.SHOPPING).filter((i) => i.id !== id);
    saveToStorage(KEYS.SHOPPING, items);
    deleteShoppingFromFirestore(id);
  },
};

// Travel info operations
export const travelInfoStorage = {
  getAll: (tripId: string): TravelInfo[] => {
    const tripIds = new Set(getTripIdsForCurrentUser());
    return getFromStorage<TravelInfo>(KEYS.TRAVEL_INFO).filter(
      (t) => t.tripId === tripId && tripIds.has(t.tripId)
    );
  },

  save: (info: TravelInfo, opts?: SaveOptions): void => {
    const items = getFromStorage<TravelInfo>(KEYS.TRAVEL_INFO);
    const index = items.findIndex((i) => i.id === info.id);
    const { item: guarded, blocked } = guardMapsLinkSave(
      index >= 0 ? items[index] : undefined, info, opts?.explicitLinkEdit);
    if (blocked) console.warn('[link-guard] Blocked overwrite of user Google Maps link for travel info', info.id);
    const stamped = { ...guarded, updatedAt: Date.now() };
    if (index >= 0) {
      items[index] = stamped;
    } else {
      items.push(stamped);
    }
    saveToStorage(KEYS.TRAVEL_INFO, items);
    saveTravelInfoToFirestore(stamped);
  },

  delete: (id: string): void => {
    const items = getFromStorage<TravelInfo>(KEYS.TRAVEL_INFO).filter((i) => i.id !== id);
    saveToStorage(KEYS.TRAVEL_INFO, items);
    deleteTravelInfoFromFirestore(id);
  },
};

// --- Cloud sync helpers ---

async function loadTripsFromFirestoreForUser(userId: string): Promise<Trip[]> {
  const [ownedSnap, sharedSnap] = await Promise.all([
    getDocs(query(collection(db, 'trips'), where('userId', '==', userId))),
    getDocs(query(collection(db, 'trips'), where('sharedWith', 'array-contains', userId))),
  ]);
  const trips: Trip[] = [];

  ownedSnap.forEach((docSnap) => {
    const data = docSnap.data() as Trip;
    trips.push({ ...data, id: docSnap.id, userId: data.userId || userId });
  });

  sharedSnap.forEach((docSnap) => {
    const data = docSnap.data() as Trip;
    if (!trips.find((trip) => trip.id === docSnap.id)) {
      trips.push({ ...data, id: docSnap.id, userId: data.userId || userId });
    }
  });

  return trips;
}

/**
 * Refresh the trip list from Firestore, then optionally merge the active trip's item data.
 * This keeps manual sync reliable for newly created trips without reloading every dataset.
 *
 * All independent fetches (trip list, trip doc, the four item
 * collections) run in parallel: previously they were three sequential
 * stages and the trip doc was fetched twice, so a manual sync took
 * roughly three network round trips instead of one.
 */
// Coalesce identical concurrent syncs (focus + visibilitychange fire
// together) and serialise different ones so they cannot race each
// other's localStorage writes.
const syncsInFlight = new Map<string, Promise<void>>();
let syncQueue: Promise<void> = Promise.resolve();

export function syncFromFirestore(tripId?: string, forceFullTripList = false): Promise<void> {
  const key = `${tripId ?? ''}|${forceFullTripList}`;
  const existing = syncsInFlight.get(key);
  if (existing) return existing;

  const run = () => syncFromFirestoreInner(tripId, forceFullTripList);
  const promise = syncQueue.then(run, run);
  syncQueue = promise.catch(() => undefined);
  syncsInFlight.set(key, promise);
  void promise.finally(() => {
    if (syncsInFlight.get(key) === promise) syncsInFlight.delete(key);
  });
  return promise;
}

async function syncFromFirestoreInner(tripId?: string, forceFullTripList = false): Promise<void> {
  const userId = getCurrentUserId();
  if (!userId) {
    clearAllTripDataFromStorage();
    return;
  }

  const targetTripId = tripId || localStorage.getItem(KEYS.CURRENT_TRIP) || null;
  const lastSyncTime = targetTripId ? getLastSyncTimestamp(targetTripId) : 0;
  // Stamp with the start time, not completion, so an edit made on
  // another device while this sync is in flight is not skipped by
  // the next incremental sync.
  const syncStartedAt = Date.now();

  try {
    // allSettled so one failing fetch (e.g. access to a shared trip was
    // revoked) does not discard the results that did arrive.
    const [tripsResult, tripDocResult, schedulesResult, expensesResult, shoppingResult, infoResult] = await Promise.allSettled([
      forceFullTripList || !targetTripId
        ? loadTripsFromFirestoreForUser(userId)
        : Promise.resolve(null),
      targetTripId
        ? getDoc(doc(collection(db, 'trips'), targetTripId))
        : Promise.resolve(null),
      targetTripId ? getTripCollectionDocs('schedules', targetTripId, lastSyncTime) : Promise.resolve(null),
      targetTripId ? getTripCollectionDocs('expenses', targetTripId, lastSyncTime) : Promise.resolve(null),
      targetTripId ? getTripCollectionDocs('shoppingItems', targetTripId, lastSyncTime) : Promise.resolve(null),
      targetTripId ? getTripCollectionDocs('travelInfo', targetTripId, lastSyncTime) : Promise.resolve(null),
    ]);
    for (const result of [tripsResult, tripDocResult, schedulesResult, expensesResult, shoppingResult, infoResult]) {
      if (result.status === 'rejected') console.error('Part of sync failed', result.reason);
    }
    const trips = tripsResult.status === 'fulfilled' ? tripsResult.value : null;
    const tripDoc = tripDocResult.status === 'fulfilled' ? tripDocResult.value : null;
    const collections = [schedulesResult, expensesResult, shoppingResult, infoResult]
      .map((result) => (result.status === 'fulfilled' ? result.value : null));
    const [schedulesData, expensesData, shoppingData, infoData] = collections;

    if (trips) {
      saveToStorage(KEYS.TRIPS, trips);
      if (targetTripId && !trips.some((trip) => trip.id === targetTripId) && !tripDoc?.exists()) {
        localStorage.removeItem(KEYS.CURRENT_TRIP);
      }
    }

    if (!targetTripId) {
      // No active trip: the refreshed list above is enough. Item data
      // for listed trips is kept, so selecting one later does not need
      // a full refetch.
      return;
    }

    const schedules = (schedulesData?.snap.docs ?? []).map((docSnap) => ({ ...(docSnap.data() as ScheduleItem), id: docSnap.id }));
    const expenses = (expensesData?.snap.docs ?? []).map((docSnap) => ({ ...(docSnap.data() as Expense), id: docSnap.id }));
    const shoppingItems = (shoppingData?.snap.docs ?? []).map((docSnap) => ({ ...(docSnap.data() as ShoppingItem), id: docSnap.id }));
    const infoItems = (infoData?.snap.docs ?? []).map((docSnap) => ({ ...(docSnap.data() as TravelInfo), id: docSnap.id }));

    // Incremental sync only fetches items changed since lastSyncTime,
    // so merge those over the saved copies by id instead of replacing
    // the trip's items (which would drop every unchanged item). On a
    // full fetch replace the trip's items so deletions made elsewhere
    // propagate.
    const mergeItems = <T extends { id: string; tripId: string }>(saved: T[], fetched: T[], full: boolean): T[] =>
      full
        ? [...saved.filter((item) => item.tripId !== targetTripId), ...fetched]
        : [...saved.filter((item) => !fetched.some((f) => f.id === item.id)), ...fetched];

    if (schedulesData) {
      const savedSchedules = getFromStorage<ScheduleItem>(KEYS.SCHEDULES);
      const mergedSchedules = schedules.map((fetched) => {
        const local = savedSchedules.find((i) => i.id === fetched.id);
        // Local record newer than cloud (e.g. link just pasted, Firestore
        // write still in flight): keep local, re-push below.
        if (local && (local.updatedAt ?? 0) > (fetched.updatedAt ?? 0)) return local;
        return mergeSyncedMapsLink(local, fetched);
      });
      saveToStorage(KEYS.SCHEDULES, mergeItems(savedSchedules, mergedSchedules, schedulesData.full));
      // Converge cloud where local user link / newer local record won.
      mergedSchedules.forEach((merged) => {
        const fetched = schedules.find((i) => i.id === merged.id);
        if (fetched && (savedMapsLink(merged) !== savedMapsLink(fetched) || (merged.updatedAt ?? 0) > (fetched.updatedAt ?? 0))) {
          saveScheduleToFirestore(merged);
        }
      });
    }
    if (expensesData) saveToStorage(KEYS.EXPENSES, mergeItems(getFromStorage<Expense>(KEYS.EXPENSES), expenses, expensesData.full));
    if (shoppingData) saveToStorage(KEYS.SHOPPING, mergeItems(getFromStorage<ShoppingItem>(KEYS.SHOPPING), shoppingItems, shoppingData.full));
    if (infoData) {
      const savedInfo = getFromStorage<TravelInfo>(KEYS.TRAVEL_INFO);
      const mergedInfo = infoItems.map((fetched) => {
        const local = savedInfo.find((i) => i.id === fetched.id);
        if (local && (local.updatedAt ?? 0) > (fetched.updatedAt ?? 0)) return local;
        return mergeSyncedMapsLink(local, fetched);
      });
      saveToStorage(KEYS.TRAVEL_INFO, mergeItems(savedInfo, mergedInfo, infoData.full));
      mergedInfo.forEach((merged) => {
        const fetched = infoItems.find((i) => i.id === merged.id);
        if (fetched && (savedMapsLink(merged) !== savedMapsLink(fetched) || (merged.updatedAt ?? 0) > (fetched.updatedAt ?? 0))) {
          saveTravelInfoToFirestore(merged);
        }
      });
    }

    if (tripDoc?.exists()) {
      const tripData = tripDoc.data() as Trip;
      const mergedTrip: Trip = { ...tripData, id: tripDoc.id, userId: tripData.userId || userId };
      const tripList = getFromStorage<Trip>(KEYS.TRIPS);
      const tripIndex = tripList.findIndex((trip) => trip.id === mergedTrip.id);
      if (tripIndex >= 0) {
        tripList[tripIndex] = mergedTrip;
      } else {
        tripList.push(mergedTrip);
      }
      saveToStorage(KEYS.TRIPS, tripList);
    }

    // Only advance the incremental watermark when every collection
    // arrived, otherwise the missing ones would never be refetched.
    if (collections.every(Boolean)) {
      setLastSyncTimestamp(targetTripId, syncStartedAt);
    }
  } catch (e) {
    console.error('Failed to sync from Firestore', e);
  }
}

export function clearUserSessionData(): void {
  clearAllTripDataFromStorage();
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
