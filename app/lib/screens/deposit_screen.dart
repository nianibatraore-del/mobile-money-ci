import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/operators.dart';
import '../widgets/operator_picker.dart';

/// Dépôt d'espèces : le client choisit le portefeuille à créditer et montre son numéro à l'agent.
/// C'est l'agent qui enregistre le dépôt depuis son onglet Agent.
class DepositScreen extends StatefulWidget {
  const DepositScreen({super.key, required this.wallets});
  final List<LinkedWallet> wallets;

  @override
  State<DepositScreen> createState() => _DepositScreenState();
}

class _DepositScreenState extends State<DepositScreen> {
  late LinkedWallet _target = widget.wallets.first;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Déposer des espèces')),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        const Text('Le dépôt se fait chez un agent du réseau. Remettez-lui vos espèces et montrez-lui cet écran.'),
        const SizedBox(height: 20),
        const Text('Portefeuille à créditer'),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final w in widget.wallets)
            ChoiceChip(
              avatar: OperatorBadge(w.operator, size: 22),
              label: Text(w.operator.short),
              selected: identical(w, _target),
              onSelected: (_) => setState(() => _target = w),
            ),
        ]),
        const SizedBox(height: 24),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(children: [
              OperatorBadge(_target.operator, size: 48),
              const SizedBox(height: 12),
              Text(_target.operator.label, style: text.titleMedium),
              const SizedBox(height: 8),
              Text(
                formatMsisdn(_target.msisdn),
                style: text.headlineMedium?.copyWith(fontWeight: FontWeight.bold, letterSpacing: 1),
              ),
            ]),
          ),
        ),
        const SizedBox(height: 20),
        const Text('L\'agent saisit ce numéro et le montant reçu. L\'argent arrive sur votre portefeuille '
            'en quelques instants, et l\'opération apparaît dans votre historique.'),
      ]),
    );
  }
}
