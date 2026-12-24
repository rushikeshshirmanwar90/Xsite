import { Colors, themed } from '@/constants/theme';
import { Text } from '@/i18n/native';
import { matchedLetters } from '@/utils/staffSearch';
import React from 'react';
import { StyleSheet } from 'react-native';

/** A person's name with the typed letters in bold colour, like shop search results */
const MatchedName: React.FC<{ name: string; query: string }> = ({ name, query }) => (
  <Text style={styles.name} translate={false}>
    {name.split(/(\s+)/).map((part, i) => {
      const hit = matchedLetters(part, query);
      return (
        <React.Fragment key={i}>
          {hit > 0 && <Text style={styles.match} translate={false}>{part.slice(0, hit)}</Text>}
          {part.slice(hit)}
        </React.Fragment>
      );
    })}
  </Text>
);

const styles = themed(() => StyleSheet.create({
  name: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  match: { fontWeight: '800', color: Colors.primaryText },
}));

export default MatchedName;
