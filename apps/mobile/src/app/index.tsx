import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Button, Card } from 'heroui-native';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../features/auth';

export default function App() {
  const insets = useSafeAreaInsets();
  const { status, user, tenantContext, logout } = useAuth();

  if (status === 'loading') {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Text className="font-sans text-xs uppercase tracking-[2px] text-muted">Restoring session...</Text>
        <StatusBar style="auto" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View className="flex-1 justify-center px-5 py-8">
        <Card className="mx-auto w-full max-w-md border border-border bg-surface">
          <Card.Body className="p-6">
            <Card.Title className="font-heading text-3xl text-foreground">BMS Control</Card.Title>
            <Card.Description className="mt-2 text-xs uppercase tracking-[2px] text-muted">
              Choose your next step
            </Card.Description>

            <View className="mt-6 gap-4">
              {status === 'authenticated' && user ? (
                <>
                  <Text className="text-sm text-foreground">Signed in as {user.email}</Text>
                  {tenantContext ? (
                    <Text className="text-xs uppercase tracking-[2px] text-muted">
                      Active tenant: {tenantContext.name} ({tenantContext.role})
                    </Text>
                  ) : null}
                  <Button variant="primary" onPress={() => void logout()}>
                    <Button.Label>Sign out</Button.Label>
                  </Button>
                </>
              ) : (
                <>
                  <Link href="/login" asChild>
                    <Button variant="primary">
                      <Button.Label>Go to login</Button.Label>
                    </Button>
                  </Link>
                  <Link href="/register" asChild>
                    <Button variant="outline">
                      <Button.Label>Go to register</Button.Label>
                    </Button>
                  </Link>
                </>
              )}
            </View>
          </Card.Body>
        </Card>
      </View>
      <StatusBar style="auto" />
    </View>
  );
}
