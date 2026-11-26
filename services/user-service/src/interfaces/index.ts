export interface IUserData {
  _id?: string;
  email: string;
  name: string;
  age: string;
  gender: "Male" | "Female";
  status: "PENDING" | "COMPLETED";
}

export interface IAuthData extends IUserData {
  password: string;
}
