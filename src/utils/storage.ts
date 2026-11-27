import { Trip, ScheduleItem, Expense, ShoppingItem, TravelInfo } from '../types';
import { auth, db } from './firebase';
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
}

function cleanData<T>(data: T): T {
  return JSON.parse(JSON.stringify(data));
}

function getCurrentUserId(): string | null {
  return auth.currentUser?.uid ?? null;
}

function getLastSyncTimestamp(): number {
  const value = Number(localStorage.getItem(KEYS.LAST_SYNC_TIME) ?? '0');
  return Number.isFinite(value) ? value : 0;
}

function setLastSyncTimestamp(timestamp: number): void {
  localStorage.setItem(KEYS.LAST_SYNC_TIME, String(timestamp));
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

  if (lastSyncTime <= 0) {
    return getDocs(baseQuery);
  }

  try {
    return await getDocs(query(
      collection(db, collectionName),
      where('tripId', '==', tripId),
      where('updatedAt', '>', lastSyncTime)
    ));
  } catch (error: any) {
    const errorText = String(error ?? '');
    const needsIndex = errorText.includes('index') || errorText.includes('FAILED_PRECONDITION') || errorText.includes('failed-precondition');

    if (needsIndex) {
      console.warn(`Firestore index missing for ${collectionName}; falling back to full trip fetch.`);
      return getDocs(baseQuery);
    }

    throw error;
  }
}

function saveTripToFirestore(trip: Trip) {
  try {
    const safeTrip = ensureTripOwnership(trip);
    const updatedTrip = { ...safeTrip, updatedAt: safeTrip.updatedAt ?? Date.now() };
    const ref = doc(collection(db, 'trips'), updatedTrip.id);
    void setDoc(ref, cleanData(updatedTrip), { merge: true });
  } catch (e) {
    console.error('Failed to save trip to Firestore', e);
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
    void setDoc(ref, updatedItem, { merge: true });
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
    const updatedExpense = { ...expense, updatedAt: expense.updatedAt ?? Date.now() };
    const ref = doc(collection(db, 'expenses'), updatedExpense.id);
    void setDoc(ref, updatedExpense, { merge: true });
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
    const updatedItem = { ...item, updatedAt: item.updatedAt ?? Date.now() };
    const ref = doc(collection(db, 'shoppingItems'), updatedItem.id);
    void setDoc(ref, updatedItem, { merge: true });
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
    void setDoc(ref, updatedInfo, { merge: true });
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

  save: (trip: Trip): void => {
    const safeTrip = ensureTripOwnership(trip);
    const trips = getFromStorage<Trip>(KEYS.TRIPS);
    const index = trips.findIndex((t) => t.id === safeTrip.id);
    if (index >= 0) {
      trips[index] = safeTrip;
    } else {
      trips.push(safeTrip);
    }
    saveToStorage(KEYS.TRIPS, trips);
    saveTripToFirestore(safeTrip);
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

  save: (item: ScheduleItem): void => {
    const items = getFromStorage<ScheduleItem>(KEYS.SCHEDULES);
    const index = items.findIndex((i) => i.id === item.id);
    if (index >= 0) {
      items[index] = item;
    } else {
      items.push(item);
    }
    saveToStorage(KEYS.SCHEDULES, items);
    saveScheduleToFirestore(item);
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

  save: (info: TravelInfo): void => {
    const items = getFromStorage<TravelInfo>(KEYS.TRAVEL_INFO);
    const index = items.findIndex((i) => i.id === info.id);
    if (index >= 0) {
      items[index] = info;
    } else {
      items.push(info);
    }
    saveToStorage(KEYS.TRAVEL_INFO, items);
    saveTravelInfoToFirestore(info);
  },

  delete: (id: string): void => {
    const items = getFromStorage<TravelInfo>(KEYS.TRAVEL_INFO).filter((i) => i.id !== id);
    saveToStorage(KEYS.TRAVEL_INFO, items);
    deleteTravelInfoFromFirestore(id);
  },
};

// --- Cloud sync helpers ---

async function loadTripsFromFirestoreForUser(userId: string): Promise<Trip[]> {
  const ownedSnap = await getDocs(query(collection(db, 'trips'), where('userId', '==', userId)));
  const trips: Trip[] = [];

  ownedSnap.forEach((docSnap) => {
    const data = docSnap.data() as Trip;
    trips.push({ ...data, id: docSnap.id, userId: data.userId || userId });
  });

  const sharedSnap = await getDocs(query(collection(db, 'trips'), where('sharedWith', 'array-contains', userId)));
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
 */
export async function syncFromFirestore(tripId?: string, forceFullTripList = false): Promise<void> {
  const userId = getCurrentUserId();
  if (!userId) {
    clearAllTripDataFromStorage();
    return;
  }

  const targetTripId = tripId || localStorage.getItem(KEYS.CURRENT_TRIP) || null;
  const lastSyncTime = getLastSyncTimestamp();

  try {
    if (forceFullTripList || !targetTripId) {
      const trips = await loadTripsFromFirestoreForUser(userId);
      saveToStorage(KEYS.TRIPS, trips);

      if (targetTripId && !trips.some((trip) => trip.id === targetTripId)) {
        localStorage.removeItem(KEYS.CURRENT_TRIP);
      }
    }

    if (targetTripId) {
      const tripSnap = await getDoc(doc(collection(db, 'trips'), targetTripId));
      if (tripSnap.exists()) {
        const tripData = tripSnap.data() as Trip;
        const trips = getFromStorage<Trip>(KEYS.TRIPS);
        const existingIndex = trips.findIndex((trip) => trip.id === targetTripId);
        const mergedTrip: Trip = {
          ...tripData,
          id: tripSnap.id,
          userId: tripData.userId || userId,
        };

        if (existingIndex >= 0) {
          trips[existingIndex] = mergedTrip;
        } else {
          trips.push(mergedTrip);
        }

        saveToStorage(KEYS.TRIPS, trips);
      }

      const [tripDoc, schedulesSnap, expensesSnap, shoppingSnap, infoSnap] = await Promise.all([
        getDoc(doc(collection(db, 'trips'), targetTripId)),
        getTripCollectionDocs('schedules', targetTripId, lastSyncTime),
        getTripCollectionDocs('expenses', targetTripId, lastSyncTime),
        getTripCollectionDocs('shoppingItems', targetTripId, lastSyncTime),
        getTripCollectionDocs('travelInfo', targetTripId, lastSyncTime),
      ]);

      const schedules = schedulesSnap.docs.map((docSnap) => ({ ...(docSnap.data() as ScheduleItem), id: docSnap.id }));
      const expenses = expensesSnap.docs.map((docSnap) => ({ ...(docSnap.data() as Expense), id: docSnap.id }));
      const shoppingItems = shoppingSnap.docs.map((docSnap) => ({ ...(docSnap.data() as ShoppingItem), id: docSnap.id }));
      const infoItems = infoSnap.docs.map((docSnap) => ({ ...(docSnap.data() as TravelInfo), id: docSnap.id }));

      const currentTrip = tripDoc.exists() ? ({ ...(tripDoc.data() as Trip), id: tripDoc.id } as Trip) : null;
      const savedSchedules = getFromStorage<ScheduleItem>(KEYS.SCHEDULES).filter((item) => item.tripId !== targetTripId);
      const savedExpenses = getFromStorage<Expense>(KEYS.EXPENSES).filter((item) => item.tripId !== targetTripId);
      const savedShopping = getFromStorage<ShoppingItem>(KEYS.SHOPPING).filter((item) => item.tripId !== targetTripId);
      const savedInfo = getFromStorage<TravelInfo>(KEYS.TRAVEL_INFO).filter((item) => item.tripId !== targetTripId);

      const mergedSchedules = lastSyncTime > 0 ? [...savedSchedules, ...schedules] : schedules;
      const mergedExpenses = lastSyncTime > 0 ? [...savedExpenses, ...expenses] : expenses;
      const mergedShopping = lastSyncTime > 0 ? [...savedShopping, ...shoppingItems] : shoppingItems;
      const mergedInfo = lastSyncTime > 0 ? [...savedInfo, ...infoItems] : infoItems;

      saveToStorage(KEYS.SCHEDULES, mergedSchedules);
      saveToStorage(KEYS.EXPENSES, mergedExpenses);
      saveToStorage(KEYS.SHOPPING, mergedShopping);
      saveToStorage(KEYS.TRAVEL_INFO, mergedInfo);

      if (currentTrip) {
        const tripList = getFromStorage<Trip>(KEYS.TRIPS);
        const tripIndex = tripList.findIndex((trip) => trip.id === currentTrip.id);
        if (tripIndex >= 0) {
          tripList[tripIndex] = currentTrip;
          saveToStorage(KEYS.TRIPS, tripList);
        }
      }

      setLastSyncTimestamp(Date.now());
      return;
    }

    // If no active trip is selected, just refresh the trip list and clear stale item data.
    saveToStorage(KEYS.SCHEDULES, []);
    saveToStorage(KEYS.EXPENSES, []);
    saveToStorage(KEYS.SHOPPING, []);
    saveToStorage(KEYS.TRAVEL_INFO, []);
    setLastSyncTimestamp(Date.now());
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
