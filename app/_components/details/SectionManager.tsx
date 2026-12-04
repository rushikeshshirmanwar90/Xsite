import { MaterialIcons } from '@expo/vector-icons';
import { Picker } from '@react-native-picker/picker';
import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors, themed } from '@/constants/theme';

type Section = {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
};

type SectionManagerProps = {
  onSectionSelect: (sectionId: string) => void;
  selectedSection: string | null;
  onAddSection?: (newSection: Section) => void;
  sections?: Section[];
  style?: any;
  compact?: boolean;
};

const SectionManager: React.FC<SectionManagerProps> = ({
  onSectionSelect,
  selectedSection,
  sections: propSections,
  style,
  compact = false
}) => {
  const [sections, setSections] = useState<Section[]>(propSections || []);
  const [showAddSectionModal, setShowAddSectionModal] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [newSectionDesc, setNewSectionDesc] = useState('');

  // Use provided sections or add a default section if none exists
  useEffect(() => {
    if (propSections && propSections.length > 0) {
      setSections(propSections);
    } else if (sections.length === 0) {
      const defaultSection = {
        id: 'default-section',
        name: 'General',
        description: 'Default section for all materials',
        createdAt: new Date().toISOString(),
      };
      setSections([defaultSection]);
      onSectionSelect(defaultSection.id);
    }
  }, [propSections]);

  const handleAddSection = () => {
    if (!newSectionName.trim()) return;

    const newSection: Section = {
      id: `section-${Date.now()}`,
      name: newSectionName.trim(),
      description: newSectionDesc.trim(),
      createdAt: new Date().toISOString(),
    };

    setSections([...sections, newSection]);
    setNewSectionName('');
    setNewSectionDesc('');
    setShowAddSectionModal(false);
    onSectionSelect(newSection.id);
  };

  if (sections.length === 0) {
    return (
      <View style={styles.emptyState}>
        <Text style={styles.emptyText}>No sections found</Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => setShowAddSectionModal(true)}
        >
          <Text style={styles.addButtonText}>+ Add Section</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, compact && styles.compactContainer, style]}>
      <View style={[styles.sectionSelector, compact && styles.compactSelector]}>
        <Picker
          selectedValue={selectedSection || sections[0]?.id}
          style={[styles.picker, compact && styles.compactPicker]}
          onValueChange={(itemValue) => onSectionSelect(itemValue)}
          dropdownIconColor={Colors.textPrimary}
        >
          {sections.map((section) => (
            <Picker.Item
              key={section.id}
              label={section.name}
              value={section.id}
            />
          ))}
        </Picker>
        <TouchableOpacity
          style={[styles.addSectionButton, compact && styles.compactAddButton]}
          onPress={() => setShowAddSectionModal(true)}
        >
          <MaterialIcons name="add" size={compact ? 20 : 24} color={Colors.onPrimary} />
        </TouchableOpacity>
      </View>

      {/* Add Section Modal */}
      <Modal
        visible={showAddSectionModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowAddSectionModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Add New Section</Text>

            <Text style={styles.label}>Section Name *</Text>
            <TextInput
              style={styles.input}
              value={newSectionName}
              onChangeText={setNewSectionName}
              placeholder="e.g., Base, First Slab, Second Slab"
              placeholderTextColor={Colors.textTertiary}
            />

            <Text style={styles.label}>Description (Optional)</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={newSectionDesc}
              onChangeText={setNewSectionDesc}
              placeholder="Add a description for this section"
              placeholderTextColor={Colors.textTertiary}
              multiline
              numberOfLines={3}
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setShowAddSectionModal(false)}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalButton, styles.addButton]}
                onPress={handleAddSection}
                disabled={!newSectionName.trim()}
              >
                <Text style={styles.addButtonText}>Add Section</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  container: {
    marginBottom: 16,
    width: '100%',
  },
  compactContainer: {
    marginBottom: 0,
    width: 'auto',
    minWidth: 150,
    maxWidth: 200,
  },
  sectionSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  compactSelector: {
    elevation: 0,
    shadowOpacity: 0,
    backgroundColor: 'transparent',
  },
  picker: {
    flex: 1,
    height: 50,
    color: Colors.textPrimary,
  },
  compactPicker: {
    height: 40,
    color: Colors.onPrimary,
    fontSize: 14,
  },
  addSectionButton: {
    backgroundColor: Colors.primary,
    height: 40,
    width: 40,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  compactAddButton: {
    height: 30,
    width: 30,
    borderRadius: 6,
    margin: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyState: {
    backgroundColor: Colors.surface,
    padding: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyText: {
    fontSize: 16,
    color: Colors.textSecondary,
    marginBottom: 12,
  },
  addButton: {
    backgroundColor: Colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  addButtonText: {
    color: Colors.onPrimary,
    fontWeight: '600',
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 20,
    width: '100%',
    maxWidth: 400,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    marginBottom: 20,
    color: Colors.textPrimary,
  },
  label: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 6,
    fontWeight: '500',
  },
  input: {
    backgroundColor: Colors.fill,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    fontSize: 14,
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 8,
  },
  modalButton: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginLeft: 12,
    minWidth: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: Colors.fill,
  },
  cancelButtonText: {
    color: Colors.textSecondary,
    fontWeight: '500',
  },
})));

export default SectionManager;
