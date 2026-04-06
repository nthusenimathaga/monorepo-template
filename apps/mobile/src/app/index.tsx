import { StatusBar } from "expo-status-bar";
import { AuthScreen } from "../features/auth";

export default function App() {
  return (
    <>
      <AuthScreen />
      <StatusBar style="auto" />
    </>
  );
}
