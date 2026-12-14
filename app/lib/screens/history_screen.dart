import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/operators.dart';
import 'operation_screen.dart';

/// Historique unifié de tous les portefeuilles.
class HistoryScreen extends StatefulWidget {
  const HistoryScreen({super.key, required this.api});
  final Api api;

  @override
  State<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends State<HistoryScreen> {
  late Future<List<Operation>> _ops = widget.api.history();

  @override
  Widget build(BuildContext context) => RefreshIndicator(
        onRefresh: () async => setState(() { _ops = widget.api.history(); }),
        child: FutureBuilder<List<Operation>>(
          future: _ops,
          builder: (context, snap) {
            if (snap.hasError) return ListView(children: [ListTile(title: Text('Erreur : ${snap.error}'))]);
            if (!snap.hasData) return const Center(child: CircularProgressIndicator());
            final ops = snap.data!;
            if (ops.isEmpty) return ListView(children: const [ListTile(title: Text('Aucune opération pour le moment.'))]);
            return ListView.separated(
              padding: const EdgeInsets.all(12),
              itemCount: ops.length,
              separatorBuilder: (_, _) => const Divider(height: 1),
              itemBuilder: (_, i) {
                final op = ops[i];
                final d = op.createdAt.toLocal();
                return ListTile(
                  title: Text(op.title),
                  subtitle: Text('${op.statusLabel} · ${d.day}/${d.month} ${d.hour}h${d.minute.toString().padLeft(2, '0')}'),
                  trailing: Text(fcfa(op.amount), style: const TextStyle(fontWeight: FontWeight.w600)),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => OperationScreen(api: widget.api, initial: op))),
                );
              },
            );
          },
        ),
      );
}
