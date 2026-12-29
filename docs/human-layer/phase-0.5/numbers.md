# Biological viability parameters

These are modelling assumptions. Test sensitivity before interpreting them as measured traits.
The parameter check reads this table alongside the common [register](../../numbers.md).

## Physics

| Field | Unit or default | Meaning | Basis | Mark |
|---|---|---|---|---|
| `maturity` | [0.75, 0.95] of nominal adult mass | Lower and upper limits of the uniform maturity threshold | A member must do most of its growing before reproducing. The upper limit lies below the asymptote of the growth curve. | tuned |
| `cargo_most` | 0.2 kg/kg living | Load at full effort outside the internal store | A 60 kg member can carry 12 kg of processed fuel. Walking and field work cost more in proportion to the actual load. | tuned |
| `cargo_life` | 7,776,000 s | Time for exposed provisions to decline to 1/e at the reference temperature | Roughly a season at the reference pace. Actual loss uses the ambient rate of fuel consumption. | tuned |

## Starting traits

`COOP` ranges from −1 to 1 with a mutation step of 0.05 before scaling. At or below zero, each member takes prey
alone and spends no extra work on processing, carrying or provisioning. All ordinary kinds start at −0.5.
The positive fraction is the effort available for these activities. The trial uses the full fraction of 1.
The choice to couple these activities in one inherited trait is a modelling assumption for this comparison.
