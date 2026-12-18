import 'package:material_ui/material_ui.dart';

import 'core/api.dart';
import 'screens/agent_screen.dart';
import 'screens/history_screen.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(MobileMoneyApp(api: await Api.create()));
}

class MobileMoneyApp extends StatefulWidget {
  const MobileMoneyApp({super.key, required this.api});
  final Api api;

  @override
  State<MobileMoneyApp> createState() => _MobileMoneyAppState();
}

class _MobileMoneyAppState extends State<MobileMoneyApp> {
  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      // Nom provisoire : la marque sera choisie plus tard.
      title: 'Mobile Money CI',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF047857)),
        useMaterial3: true,
      ),
      home: widget.api.isLoggedIn
          ? MainShell(api: widget.api, onLogout: () async {
              await widget.api.logout();
              setState(() {});
            })
          : LoginScreen(api: widget.api, onLoggedIn: () => setState(() {})),
    );
  }
}

/// Navigation principale. L'onglet Agent n'apparaît que pour les comptes agents.
class MainShell extends StatefulWidget {
  const MainShell({super.key, required this.api, required this.onLogout});
  final Api api;
  final VoidCallback onLogout;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final isAgent = widget.api.role == 'agent';
    final pages = [
      HomeScreen(api: widget.api),
      HistoryScreen(api: widget.api),
      if (isAgent) AgentScreen(api: widget.api),
    ];
    return Scaffold(
      appBar: AppBar(
        title: const Text(demoMode ? 'Mobile Money CI · démo' : 'Mobile Money CI'),
        actions: [IconButton(onPressed: widget.onLogout, icon: const Icon(Icons.logout), tooltip: 'Se déconnecter')],
      ),
      body: SafeArea(child: pages[_tab.clamp(0, pages.length - 1)]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab.clamp(0, pages.length - 1),
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: [
          const NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Accueil'),
          const NavigationDestination(icon: Icon(Icons.receipt_long_outlined), label: 'Historique'),
          if (isAgent) const NavigationDestination(icon: Icon(Icons.storefront_outlined), label: 'Agent'),
        ],
      ),
    );
  }
}
