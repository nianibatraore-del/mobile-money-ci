import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/operators.dart';

/// Suit une opération jusqu'à la fin : validation chez l'opérateur, code de retrait, reçu.
class OperationScreen extends StatefulWidget {
  const OperationScreen({super.key, required this.api, required this.initial});
  final Api api;
  final Operation initial;

  @override
  State<OperationScreen> createState() => _OperationScreenState();
}

class _OperationScreenState extends State<OperationScreen> {
  late Operation _op = widget.initial;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    // Les webhooks de l'agrégateur font avancer l'opération côté serveur ; l'app relit toutes les 3 s.
    _timer = Timer.periodic(const Duration(seconds: 3), (_) => _refresh());
  }

  Future<void> _refresh() async {
    try {
      final op = await widget.api.operation(_op.id);
      if (!mounted) return;
      setState(() => _op = op);
      if (op.isFinal) _timer?.cancel();
    } catch (_) {
      // Réseau instable : on réessaie au prochain tour.
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final op = _op;
    final (IconData icon, Color color) = switch (op.status) {
      'completed' => (Icons.check_circle, Colors.green.shade700),
      'failed' || 'needs_review' => (Icons.error, Theme.of(context).colorScheme.error),
      'refunded' => (Icons.undo, Colors.blueGrey),
      _ => (Icons.hourglass_top, Colors.amber.shade800),
    };
    return Scaffold(
      appBar: AppBar(title: Text(op.title)),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        Icon(icon, size: 72, color: color),
        const SizedBox(height: 12),
        Text(op.statusLabel, textAlign: TextAlign.center, style: text.titleLarge),
        const SizedBox(height: 8),
        Text(fcfa(op.amount), textAlign: TextAlign.center, style: text.headlineMedium?.copyWith(fontWeight: FontWeight.bold)),
        const SizedBox(height: 16),
        if (op.status == 'collect_pending' && op.checkoutUrl != null) ...[
          Text(
            'Validez le paiement de ${fcfa(op.total)} avec votre compte ${op.source?.label ?? ''} sur la page sécurisée.',
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => launchUrl(Uri.parse(op.checkoutUrl!), mode: LaunchMode.externalApplication),
            icon: const Icon(Icons.lock_outline),
            label: const Text('Valider le paiement'),
          ),
        ] else if (op.status == 'collect_pending')
          Text(
            '${op.source?.label ?? 'Votre opérateur'} vous envoie une demande de paiement de ${fcfa(op.total)}. '
            'Saisissez votre code ${op.source?.short ?? ''} sur votre téléphone pour l\'accepter.',
            textAlign: TextAlign.center,
          ),
        if (op.status == 'code_active' && op.withdrawalCode != null) ...[
          const Text('Présentez ce code à l\'agent :', textAlign: TextAlign.center),
          const SizedBox(height: 8),
          SelectableText(
            '${op.withdrawalCode!.substring(0, 3)} ${op.withdrawalCode!.substring(3)}',
            textAlign: TextAlign.center,
            style: text.displaySmall?.copyWith(fontWeight: FontWeight.bold, letterSpacing: 4),
          ),
          const SizedBox(height: 8),
          const Text('Valable 15 minutes. Passé ce délai, vous êtes remboursé automatiquement.', textAlign: TextAlign.center),
        ],
        if (op.failureReason != null) Text(op.failureReason!, textAlign: TextAlign.center),
        const SizedBox(height: 24),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(children: [
              _Line('Frais', fcfa(op.fee)),
              _Line('Total', fcfa(op.total)),
              _Line('Référence', op.id.substring(0, 8).toUpperCase()),
            ]),
          ),
        ),
        const SizedBox(height: 24),
        FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Retour à l\'accueil')),
      ]),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [Expanded(child: Text(label)), Text(value)]),
      );
}
