export const recommenderKeys = {
  all: ["recommend"] as const,
  getUserMealPlan: (userId: string) =>
    [...recommenderKeys.all, "getUserMealPlan", userId] as const,
  //   byId: (id: number) => [...recommenderKeys.all, "byId", id] as const,
  //   groupedCategorySubcategory: () =>
  //     [...recommenderKeys.all, "getGroupedSubCat"] as const,
};

export const medicationKeys = {
  all: ["medication"] as const,
  getUserMedications: (userId: string) =>
    [...medicationKeys.all, "getUserMedications", userId] as const,
  getMedicationDetails: (userId: string, medicationId?: string) =>
    [...medicationKeys.all, "medication", medicationId] as const,
};

export const cgmKeys = {
  all: ["cgm"] as const,
  getSensor: (userId: string) => [...cgmKeys.all, "getSensor", userId] as const,
  getStatus24H: (userId: string) =>
    [...cgmKeys.all, "get24HStatus", userId] as const,
  getAGPReport: (userId: string) =>
    [...cgmKeys.all, "agpReport", userId] as const,
  glucoseKey: (userId: string) => ["glucose", "24h", userId] as const,
};
// Keys are user-independent on purpose: useNotificationSocket removes every ["notifications"]
// query when it unmounts on sign-out, so one user's inbox can never show up for the next one.

export const notificationKeys = {
  unread: ["notifications", "unread"] as const,
  list: ["notifications", "list"] as const,
};
export const userKeys = {
  all: ["user"] as const,
  getUser: (userId: string) => [...userKeys.all, "getUser", userId] as const,
};
