import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { formatPrice, formatQty, oneUnit } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React from 'react'
import { Text, tr } from '@/i18n/native';
import { StyleSheet, View } from 'react-native'

// Totals worked out from the per-unit prices as they're typed (Add stock, Add
// product). The vendor enters cost and selling price per unit; this shows what
// the whole lot cost, what it sells for, and the profit, so nothing is worked
// out by hand. With no quantity yet it shows the profit per unit.

type Props = {
  /** units in this lot; 0 or less shows per-unit figures only */
  qty: number
  unit: string
  /** paise per unit, null when not entered */
  buy: number | null
  sell: number | null
  gstRate: number
  /** selling price already includes GST */
  inclGst: boolean
}

export default function PriceTotals({ qty, unit, buy, sell, gstRate, inclGst }: Props) {
  const hasBuy = buy !== null && Number.isFinite(buy)
  const hasSell = sell !== null && Number.isFinite(sell) && sell > 0
  if (!hasBuy && !hasSell) return null

  const per = unit ? oneUnit(unit) : 'unit'
  const lot = qty > 0 && Number.isFinite(qty)
  const many = (paise: number) => Math.round(paise * (lot ? qty : 1))
  const qtyText = `${formatQty(qty)} ${unit || 'units'}`

  const cost = hasBuy ? many(buy!) : null
  const sale = hasSell ? many(sell!) : null
  // What builders pay in all: GST on top unless the price already has it
  const saleWithGst = sale !== null && !inclGst && gstRate > 0 ? Math.round(sale * (1 + gstRate / 100)) : null
  const profit = cost !== null && sale !== null ? sale - cost : null
  const loss = profit !== null && profit < 0
  const percent = profit !== null && cost ? Math.round((profit / cost) * 1000) / 10 : null

  return (
    <View style={styles.card} accessibilityLabel={tr("Totals")}>
      {cost !== null && (
        <Line
          label={lot ? 'Total cost' : `Cost per ${per}`}
          detail={lot ? `${qtyText} × ${formatPrice(buy)}` : undefined}
          value={formatPrice(cost)}
        />
      )}
      {sale !== null && (
        <Line
          label={lot ? 'Total selling value' : `Sells for, per ${per}`}
          detail={lot ? `${qtyText} × ${formatPrice(sell)}` : undefined}
          value={formatPrice(sale)}
          sub={saleWithGst !== null ? `${formatPrice(saleWithGst)} with ${gstRate}% GST` : undefined}
        />
      )}
      {profit !== null && (
        <>
          <View style={styles.rule} />
          <View style={[styles.profit, loss && styles.loss]}>
            <Ionicons name={loss ? 'trending-down' : 'trending-up'} size={18} color={loss ? Colors.errorText : Colors.successText} />
            <Text style={[styles.profitLabel, loss && styles.lossText]}>
              {loss ? 'Loss' : 'Profit'}
              {lot ? ' on this lot' : ` per ${per}`}
              {percent !== null && !loss ? ` · ${percent}%` : ''}
            </Text>
            <Text style={[styles.profitValue, loss && styles.lossText]}>{formatPrice(Math.abs(profit))}</Text>
          </View>
        </>
      )}
    </View>
  )
}

function Line({ label, detail, value, sub }: { label: string; detail?: string; value: string; sub?: string }) {
  return (
    <View style={styles.line}>
      <View style={styles.lineLeft}>
        <Text style={styles.lineLabel}>{label}</Text>
        {!!detail && (
          <Text style={styles.lineDetail} numberOfLines={1}>
            {detail}
          </Text>
        )}
      </View>
      <View style={styles.lineRight}>
        <Text style={styles.lineValue}>{value}</Text>
        {!!sub && <Text style={styles.lineSub}>{sub}</Text>}
      </View>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    card: {
      marginTop: Spacing.sm,
      padding: Spacing.sm + 2,
      gap: Spacing.xs,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    line: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
    lineLeft: { flex: 1, minWidth: 0 },
    lineLabel: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    lineDetail: { ...Type.caption1, color: Colors.textSecondary, marginTop: 1 },
    lineRight: { alignItems: 'flex-end' },
    lineValue: { ...Type.headline, color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    lineSub: { ...Type.caption2, color: Colors.textTertiary, marginTop: 1 },
    rule: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginVertical: 2 },
    profit: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      minHeight: 40,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.sm,
      backgroundColor: Colors.successLight,
    },
    loss: { backgroundColor: Colors.errorLight },
    profitLabel: { ...Type.subhead, fontWeight: '700', color: Colors.successText, flex: 1 },
    profitValue: { ...Type.headline, color: Colors.successText, fontVariant: ['tabular-nums'] },
    lossText: { color: Colors.errorText },
  })
)
