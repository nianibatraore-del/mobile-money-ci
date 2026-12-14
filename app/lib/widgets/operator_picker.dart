import 'package:material_ui/material_ui.dart';

import '../core/operators.dart';

/// Pastille ronde aux couleurs de l'opérateur.
class OperatorBadge extends StatelessWidget {
  const OperatorBadge(this.op, {super.key, this.size = 36});
  final Operator op;
  final double size;

  @override
  Widget build(BuildContext context) => CircleAvatar(
        radius: size / 2,
        backgroundColor: op.color,
        child: Text(op.short[0], style: TextStyle(color: op.onColor, fontWeight: FontWeight.bold)),
      );
}

/// Choix d'un opérateur parmi une liste.
class OperatorPicker extends StatelessWidget {
  const OperatorPicker({super.key, required this.value, required this.onChanged, this.options = Operator.values});
  final Operator? value;
  final ValueChanged<Operator> onChanged;
  final List<Operator> options;

  @override
  Widget build(BuildContext context) => Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final op in options)
            ChoiceChip(
              avatar: OperatorBadge(op, size: 22),
              label: Text(op.short),
              selected: value == op,
              onSelected: (_) => onChanged(op),
            ),
        ],
      );
}
