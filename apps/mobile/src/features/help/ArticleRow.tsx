import { View } from 'react-native';
import { open } from '../../lib/open';
import { Badge, Row, Txt } from '../../ui/kit';
import { categoryLabel, readingTime, type Article } from './search';

export const ArticleRows = ({ items, brief = false }: { items: Article[]; brief?: boolean }) => (
  <View>
    {items.map((item, index) => (
      <Row
        key={item.slug}
        last={index === items.length - 1}
        label={item.title}
        hint={brief ? undefined : item.summary}
        onPress={() => open(`/aide/${item.slug}`)}
      >
        {brief ? (
          <Txt>{item.title}</Txt>
        ) : (
          <View style={{ gap: 4 }}>
            <Txt kind="strong" lines={2}>
              {item.title}
            </Txt>
            <Txt color="text-2" lines={2}>
              {item.summary}
            </Txt>
            <Txt kind="small">
              {categoryLabel(item.category)} · {readingTime(item)} de lecture
            </Txt>
            {item.role && <Badge label={`Rôle ${item.role}`} tone="marine" />}
          </View>
        )}
      </Row>
    ))}
  </View>
);
