import { Colors, themed } from '@/constants/theme';
import BillViewerModal from '@/components/common/BillViewerModal';
import apiClient from '@/utils/axiosConfig';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

interface ProjectPhotosProps {
  projectId?: string;
  clientId?: string;
  /** Photos already loaded by the screen; when given, nothing is fetched here. */
  photos?: string[] | null;
}

const THUMB_HEIGHT = 96;
const THUMB_WIDTH = Math.round(THUMB_HEIGHT * 1.618); // golden rectangle

/**
 * Site photos the owner uploaded from the web portal (stored as Cloudinary URLs
 * on the project). Shows a swipeable strip; tapping a photo opens it full screen.
 * Renders nothing when the project has no photos.
 */
const ProjectPhotos: React.FC<ProjectPhotosProps> = ({ projectId, clientId, photos: givenPhotos }) => {
  const [fetchedPhotos, setPhotos] = useState<string[] | null>(null);
  const external = givenPhotos !== undefined;
  const photos = external ? givenPhotos : fetchedPhotos;
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  useEffect(() => {
    if (external || !projectId || !clientId) return;
    let alive = true;
    apiClient
      .get(`/api/project`, { params: { id: projectId, clientId, excludeMaterials: true } })
      .then((res) => {
        const images = (res.data as any)?.data?.images;
        if (alive) setPhotos(Array.isArray(images) ? images.filter(Boolean) : []);
      })
      .catch(() => alive && setPhotos([]));
    return () => {
      alive = false;
    };
  }, [projectId, clientId, external]);

  // Nothing to show (or still waiting for the company id)
  if (photos !== null && photos.length === 0) return null;
  if (!external && (!projectId || !clientId)) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.headingRow}>
        <Text style={styles.heading} accessibilityRole="header">
          Photos
        </Text>
        {!!photos && <Text style={styles.count}>{photos.length}</Text>}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {photos === null
          ? [0, 1, 2].map((i) => <View key={i} style={[styles.thumb, styles.skeleton]} />)
          : photos.map((uri, index) => (
              <Pressable
                key={`${uri}-${index}`}
                onPress={() => setViewerIndex(index)}
                style={({ pressed }) => [styles.thumb, pressed && styles.thumbPressed]}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Project photo ${index + 1} of ${photos.length}`}
                accessibilityHint="Opens the photo full screen"
              >
                <Image
                  source={{ uri }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={200}
                  cachePolicy="memory-disk"
                  recyclingKey={uri}
                  accessibilityIgnoresInvertColors
                />
                {index === 0 && (
                  <View style={styles.coverTag}>
                    <Text style={styles.coverTagText}>Cover</Text>
                  </View>
                )}
              </Pressable>
            ))}
      </ScrollView>

      {!!photos?.length && (
        <BillViewerModal
          visible={viewerIndex !== null}
          images={photos}
          initialIndex={viewerIndex ?? 0}
          onClose={() => setViewerIndex(null)}
          title="Photo"
          icon="image-outline"
        />
      )}
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  wrap: {
    marginBottom: 20,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginBottom: 10,
  },
  heading: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  count: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  strip: {
    gap: 10,
    paddingRight: 4,
  },
  thumb: {
    width: THUMB_WIDTH,
    height: THUMB_HEIGHT,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: Colors.fill,
  },
  thumbPressed: {
    opacity: 0.85,
  },
  skeleton: {
    opacity: 0.7,
  },
  coverTag: {
    position: 'absolute',
    left: 8,
    top: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
  },
  coverTagText: {
    color: Colors.onPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
})));

export default ProjectPhotos;
